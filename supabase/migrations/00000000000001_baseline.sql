-- The whole schema, as every migration up to 20261228100000 built it. A change is a new file beside this one (docs/RUNBOOK.md §9).

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- A new function is executable by its owner and service_role only, and a session holds nothing on a new table.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- Some functions come before the tables they read.
SET check_function_bodies = false;

CREATE FUNCTION public.append_scan_stage_event(p_scan_id uuid, p_event jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  update public.scans
     set stage_events = scans.stage_events || jsonb_build_array(p_event)
   where scans.id = p_scan_id
     and not exists (
           select 1
             from jsonb_array_elements(scans.stage_events) as recorded
            where jsonb_exists(recorded, 'ending')
         );
end;
$$;

CREATE FUNCTION public.apply_setup_choice(p_site_id uuid, p_kind text, p_hostname text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_destination_id uuid;
  v_kind text;
  v_hostname text;
begin
  -- The site row's lock serialises two presses, so the second sees the first's destination.
  perform 1 from public.sites where id = p_site_id for update;
  if not found then
    raise exception 'apply_setup_choice: no site % exists', p_site_id;
  end if;

  select id, kind, hostname into v_destination_id, v_kind, v_hostname
    from public.destinations
   where site_id = p_site_id and deleted_at is null
   for update;

  if v_destination_id is not null then
    if v_kind is distinct from p_kind or lower(v_hostname) is distinct from lower(p_hostname) then
      update public.destinations
         set kind = p_kind,
             health = 'expired',
             hostname = p_hostname,
             hostname_state = case when p_hostname is null then null else 'pending_dns' end,
             hostname_checked_at = null
       where id = v_destination_id;
    end if;
    return v_destination_id;
  end if;

  insert into public.destinations (site_id, kind, health, hostname, hostname_state)
  values (
    p_site_id,
    p_kind,
    'expired',
    p_hostname,
    -- A host nobody has pointed yet is waiting for DNS; a destination with no host of its own has no such state.
    case when p_hostname is null then null else 'pending_dns' end
  )
  returning id into v_destination_id;

  return v_destination_id;
end;
$$;

CREATE FUNCTION public.box_trigger_claim(p_site uuid, p_code text, p_read text, p_at timestamp with time zone, p_cap integer) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  claimed bigint;
  kind_of text := split_part(p_code, ':', 1);
begin
  -- One claimer per site and kind at a time, so the count and the insert are one step and two calls cannot pass the cap.
  perform pg_advisory_xact_lock(hashtextextended(p_site::text || ':' || kind_of, 0));
  if (select count(*) from public.ops_events
        where kind = 'box_trigger' and site_id = p_site and code like kind_of || ':%'
          and at >= date_trunc('day', p_at at time zone 'UTC') at time zone 'UTC') >= p_cap then
    return 'capped';
  end if;
  insert into public.ops_events (at, kind, read, site_id, code)
  values (p_at, 'box_trigger', p_read, p_site, p_code)
  on conflict (site_id, code) where kind = 'box_trigger' do nothing
  returning id into claimed;
  return case when claimed is null then 'held' else 'claimed' end;
end;
$$;

CREATE FUNCTION public.draft_ledger_cents(p_draft_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
    from public.fetches f
   where f.draft_id = p_draft_id;
$$;

CREATE FUNCTION public.drafts_cost_from_ledger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  new.cost_cents := new.carried_cents + public.draft_ledger_cents(new.id);
  return new;
end;
$$;

CREATE FUNCTION public.drafts_passage_is_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.grounded_fact is not null
     and (old.grounded_fact ->> 'passage') is distinct from (new.grounded_fact ->> 'passage') then
    raise exception
      'drafts.grounded_fact->>''passage'' is written once and never rewritten (BUILD §8 hard rule 1)';
  end if;
  return new;
end;
$$;

CREATE FUNCTION public.fetch_outcome(p_payload jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when jsonb_typeof(p_payload) <> 'object' then 'ok'
    when p_payload ? 'refusal' then case when p_payload ->> 'refusal' = 'timeout' then 'timeout' else 'failed' end
    when p_payload ? 'vendorFailure' then case when p_payload ->> 'vendorFailure' = 'timeout' then 'timeout' else 'failed' end
    when p_payload ? 'parseOutcome' and p_payload ->> 'parseOutcome' <> 'success' then
      case when p_payload ->> 'failure' = 'timeout' then 'timeout' else 'failed' end
    else 'ok'
  end;
$$;

CREATE FUNCTION public.fetches_attribute() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.site_id is null then
    select s.site_id into new.site_id from public.scans s where s.id = new.scan_id;
  end if;
  if new.activity is null then
    new.activity := public.scan_activity(new.scan_id);
  end if;
  if new.outcome is null then
    new.outcome := public.fetch_outcome(new.payload);
  end if;
  return new;
end;
$$;

CREATE FUNCTION public.fetches_free_spend_since(p_since timestamp with time zone) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
  from public.fetches f
  where f.created_at >= p_since
    and f.site_id is null;
$$;

CREATE FUNCTION public.fetches_html_due(p_before timestamp with time zone, p_limit integer) RETURNS TABLE(id uuid, scan_id uuid, source text, cache_key text, stored_bytes integer, has_facts boolean, has_text boolean)
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET statement_timeout TO '5s'
    AS $$
  -- The limit comes first and each derived-row check is a lateral key lookup, which the planner can neither hash nor turn into a scan.
  select f.id, f.scan_id, f.source, f.cache_key, pg_column_size(f.payload), ff.found is not null, ft.found is not null
  from (select d.id, d.scan_id, d.source, d.cache_key, d.payload, d.created_at
        from public.fetches d
        where d.source in ('egress.safeFetch', 'on_page/instant_pages')
          and d.html_pruned_at is null
          and d.created_at < p_before
        order by d.created_at
        limit least(p_limit, 25)) f
  left join lateral (select true as found from public.fetch_facts x where x.fetch_id = f.id limit 1) ff on true
  left join lateral (select true as found from public.fetch_text x where x.fetch_id = f.id limit 1) ft on true
  order by f.created_at;
$$;

CREATE FUNCTION public.fetches_html_prune(p_ids uuid[]) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    SET statement_timeout TO '5s'
    AS $$
declare
  emptied integer;
begin
  update public.fetches f
     set payload = case when jsonb_typeof(f.payload) = 'array'
                        then f.payload #- '{0,html}'
                        else f.payload - 'html' end,
         html_pruned_at = now()
   where f.id = any(p_ids)
     and f.html_pruned_at is null
     -- The repeated `any(p_ids)` lets each check look up only the given keys, never scan the derived tables.
     and exists (select 1 from public.fetch_facts ff where ff.fetch_id = f.id and ff.fetch_id = any(p_ids))
     and exists (select 1 from public.fetch_text ft where ft.fetch_id = f.id and ft.fetch_id = any(p_ids));
  get diagnostics emptied = row_count;
  return emptied;
end;
$$;

CREATE FUNCTION public.fetches_roll_up() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.scans set cost_cents = carried_cents + public.scan_ledger_cents(id) where id = new.scan_id;
  if new.draft_id is not null then
    update public.drafts set cost_cents = carried_cents + public.draft_ledger_cents(id) where id = new.draft_id;
  end if;
  if tg_op = 'UPDATE' and old.draft_id is not null and old.draft_id is distinct from new.draft_id then
    update public.drafts set cost_cents = carried_cents + public.draft_ledger_cents(id) where id = old.draft_id;
  end if;
  return null;
end;
$$;

CREATE FUNCTION public.fetches_site_spend_since(p_site_id uuid, p_since timestamp with time zone) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
  from public.fetches f
  join public.scans s on s.id = f.scan_id
  where s.site_id = p_site_id
    and f.created_at >= p_since;
$$;

CREATE FUNCTION public.fetches_spend_since(p_since timestamp with time zone) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
  from public.fetches f
  where f.created_at >= p_since;
$$;

CREATE FUNCTION public.is_test_domain(p_domain text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select p_domain is not null and (
    lower(p_domain) in ('example.com', 'example.net', 'example.org', 'localhost')
    or lower(p_domain) ~ '\.(example\.(com|net|org)|test|example|invalid|localhost)$'
  );
$_$;

CREATE FUNCTION public.job_days_add(p_job_id text, p_day date, p_site_id uuid, p_cpu_ms bigint, p_wall_ms bigint) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  insert into public.job_days as d (job_id, day, site_id, invocations, cpu_ms, wall_ms, updated_at)
  values (p_job_id, p_day, p_site_id, 1, p_cpu_ms, p_wall_ms, now())
  on conflict (job_id, day, site_id) do update set
    invocations = d.invocations + excluded.invocations,
    cpu_ms = d.cpu_ms + excluded.cpu_ms,
    wall_ms = d.wall_ms + excluded.wall_ms,
    updated_at = excluded.updated_at;
$$;

CREATE TABLE public.known_content (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid NOT NULL,
    source text NOT NULL,
    ref text NOT NULL,
    url text,
    title text NOT NULL,
    live boolean DEFAULT true NOT NULL,
    published_at timestamp with time zone,
    seen_at timestamp with time zone DEFAULT now() NOT NULL,
    search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, title)) STORED,
    CONSTRAINT known_content_source CHECK ((source = ANY (ARRAY['reachkit'::text, 'wordpress'::text, 'site'::text]))),
    CONSTRAINT known_content_title_length CHECK ((char_length(title) <= 500)),
    CONSTRAINT known_content_identity UNIQUE (site_id, source, ref),
    CONSTRAINT known_content_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.known_content IS 'One row per page the site already has, from all three sources: pages ReachKit published or has waiting, posts on a connected WordPress, and the main site''s crawled pages. Read before a page is planned (is this topic already covered?) and before one is written (what may it link to?). Issue #928, SPEC.md §7 2026-09-20.';
COMMENT ON COLUMN public.known_content.ref IS 'The page''s identity within its own source — publication or draft id, WordPress post id, or URL for a crawled page. Never an identity of our own, so a refresh updates rather than duplicates.';
COMMENT ON COLUMN public.known_content.live IS 'Whether a reader can open it now. A queued draft of ours and a WordPress post still in draft are known content and are not link targets.';
COMMENT ON COLUMN public.known_content.search IS 'The title, for the full-text half of the topic search. Generated, so no writer can forget it.';
CREATE INDEX known_content_search ON public.known_content USING gin (search);
CREATE INDEX known_content_title_trgm ON public.known_content USING gin (title public.gin_trgm_ops);

CREATE FUNCTION public.known_content_near(p_site_id uuid, p_query text, p_limit integer DEFAULT 25) RETURNS SETOF public.known_content
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select k.*
    from public.known_content k
   where k.site_id = p_site_id
     and (
       k.search @@ pg_catalog.websearch_to_tsquery('simple', p_query)
       or public.similarity(k.title, p_query) >= public.show_limit()
     )
   order by public.similarity(k.title, p_query) desc, k.published_at desc nulls last
   limit greatest(p_limit, 0);
$$;
COMMENT ON FUNCTION public.known_content_near(p_site_id uuid, p_query text, p_limit integer) IS 'The rows of one site''s known content worth scoring against a planned topic: those sharing a word with it (full-text) or spelled almost like it (trigram). Scoring and the repeat threshold are the application''s (src/lib/known-content), so the database holds no second policy.';

CREATE FUNCTION public.opportunities_acceptance_is_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.acceptance is distinct from old.acceptance then
    raise exception
      'opportunities.acceptance is written once and never rewritten (opportunity %)', old.id
      using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end;
$$;

CREATE FUNCTION public.opportunities_touch_status_changed_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

CREATE FUNCTION public.publications_acceptance_is_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.acceptance is not null and new.acceptance is distinct from old.acceptance then
    raise exception
      'publications.acceptance is written once and never rewritten (publication %)', old.id
      using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end;
$$;

CREATE FUNCTION public.publish_delivered(p_id uuid, p_row jsonb, p_replaced uuid[]) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  r public.publications := jsonb_populate_record(null::public.publications, p_row);
begin
  update public.publications set
    delivery_state = r.delivery_state,
    published_at = r.published_at,
    live_url = r.live_url,
    made_live_by_us = r.made_live_by_us,
    verify_due_at = r.verify_due_at,
    search_reading = coalesce(r.search_reading, search_reading)
  where id = p_id;
  update public.publications set unpublished_at = r.published_at, unpublish_outcome = 'replaced'
  where id = any(p_replaced) and published_at is not null and unpublished_at is null;
end;
$$;

CREATE FUNCTION public.publish_transition(p_draft_id uuid, p_from text, p_to text, p_record jsonb) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  moved integer;
begin
  update public.drafts set
    state = p_to,
    transitions = coalesce(transitions, '[]'::jsonb) || jsonb_build_array(p_record),
    publishable_since = case
      when p_to in ('in_review', 'approved', 'failed') then coalesce(publishable_since, now())
      when p_to in ('published', 'skipped', 'unpublished') then null
      else publishable_since
    end
  where id = p_draft_id and state = p_from;

  get diagnostics moved = row_count;
  return moved = 1;
end;
$$;

CREATE FUNCTION public.record_publication_read(p_site_id uuid, p_publication_id uuid, p_day date, p_engine text, p_kind text, p_keep_days integer) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_kind text := p_kind;
begin
  -- A ChatGPT fetch the day we paid ChatGPT to answer about the site may be our own asking.
  if p_kind = 'answer_fetch' and p_engine = 'chatgpt' and exists (
    select 1
      from public.fetches f
     where f.site_id = p_site_id
       and f.source = 'ai_optimization/chat_gpt/llm_scraper'
       and f.created_at >= p_day::timestamp at time zone 'UTC'
       and f.created_at < (p_day + 1)::timestamp at time zone 'UTC'
  ) then
    v_kind := 'own_fetch';
  end if;

  insert into public.publication_reads (site_id, publication_id, day, engine, kind, hits)
  select p.site_id, p.id, p_day, p_engine, v_kind, 1
    from public.publications p
   where p.id = p_publication_id
     and p.site_id = p_site_id
  on conflict (publication_id, day, engine, kind)
  do update set hits = public.publication_reads.hits + 1;

  delete from public.publication_reads
   where site_id = p_site_id
     and day < p_day - p_keep_days;
end;
$$;

CREATE TABLE public.scans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid,
    domain text NOT NULL,
    tier text NOT NULL,
    status text NOT NULL,
    score integer,
    drivers jsonb,
    report jsonb,
    cost_cents numeric(12,4) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    network_hash text,
    finished_at timestamp with time zone,
    from_incomplete_rescan boolean DEFAULT false NOT NULL,
    is_current boolean DEFAULT false NOT NULL,
    supersedes_scan_id uuid,
    correction_state text DEFAULT 'none'::text NOT NULL,
    stopped_reason text DEFAULT 'complete'::text NOT NULL,
    week_start date,
    digest_sent_at timestamp with time zone,
    stage_events jsonb DEFAULT '[]'::jsonb NOT NULL,
    free_page_state text,
    free_page_claimed_at timestamp with time zone,
    free_page_title text,
    free_page_markdown text,
    market_digest_at timestamp with time zone,
    remeasure_of uuid,
    smoke boolean DEFAULT false NOT NULL,
    health jsonb,
    carried_cents numeric(12,4) DEFAULT 0 NOT NULL,
    listing_category text GENERATED ALWAYS AS (NULLIF(btrim((report #>> '{market,value,profile,category}'::text[])), ''::text)) STORED,
    ref text,
    tile_reads jsonb,
    market_because text GENERATED ALWAYS AS ((report #>> '{market,because}'::text[])) STORED,
    came_from text,
    first_page jsonb,
    CONSTRAINT scans_free_page_state_check CHECK ((free_page_state = ANY (ARRAY['writing'::text, 'written'::text, 'refused'::text]))),
    CONSTRAINT scans_free_page_written_has_page CHECK (((free_page_state IS DISTINCT FROM 'written'::text) OR ((free_page_title IS NOT NULL) AND (free_page_markdown IS NOT NULL)))),
    CONSTRAINT scans_ref_check CHECK (((ref IS NULL) OR (ref ~ '^[a-z]{1,16}$'::text))),
    CONSTRAINT scans_status_check CHECK ((status = ANY (ARRAY['running'::text, 'done'::text, 'degraded'::text, 'failed'::text]))),
    CONSTRAINT scans_stopped_reason_check CHECK ((stopped_reason = ANY (ARRAY['complete'::text, 'time_ceiling'::text, 'spend_ceiling'::text, 'site_unreadable'::text, 'failed'::text]))),
    CONSTRAINT scans_tier_check CHECK ((tier = ANY (ARRAY['free'::text, 'deep'::text, 'weekly'::text, 'first_page'::text]))),
    CONSTRAINT scans_verdict_score_consistency CHECK ((((((report -> 'verdict'::text) -> 'scoreAndBand'::text) ->> 'kind'::text) = 'unmeasured'::text) = (score IS NULL))),
    CONSTRAINT scans_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.scans.digest_sent_at IS 'BUILD §12 (issue #181). When the Monday digest for this site-week was accepted by the send seam. Null means not sent — including sends the seam refused, which are retried on the next tick rather than burning the week.';
COMMENT ON COLUMN public.scans.stage_events IS 'The pass''s stage transitions and its one ending, in the order they happened, each element a `StageEvent` from src/lib/scan/stages.ts serialised verbatim. Appended by that module''s producers through append_scan_stage_event; read by progress(scanId), which replays the array and then polls it, so the progress stream crosses the process boundary between the invocation that runs the pass and the one that serves GET /api/scan/{scanId}/progress (issue #540).';
COMMENT ON COLUMN public.scans.market_digest_at IS 'Issue 796. When the owner''s Monday market digest read this weekly pass (too small or not). Null means not yet read, including a digest the send seam refused, which the next maintenance tick retries.';
COMMENT ON COLUMN public.scans.smoke IS 'Issue 1286 (D57). True where scripts/smoke.sh started this free scan. Read by the Monday owner digest to report smoke tests apart from customers'' free scans; never read by admission.';
COMMENT ON COLUMN public.scans.health IS 'Issue 1287 (D58). The pass''s own health checks: { at, checks: [{ check, pass, detail, items }] }. Null where no check ran. A failing check keeps the headline numbers on the last healthy pass and is listed in the Monday owner digest; the pass''s data stays stored.';
COMMENT ON COLUMN public.scans.carried_cents IS 'Issue 1478. Spend this row counts that its own ledger rows do not hold: the retried report''s spend a retry carries (issue 715). cost_cents = carried_cents + the ledger.';
COMMENT ON COLUMN public.scans.ref IS 'Owner D7, 2026-11-15, #2689. The allow-listed outreach tag (?ref=) on the landing link that started this free scan, else null. Never read by admission, the bounds, cost attribution or the report.';
COMMENT ON COLUMN public.scans.tile_reads IS 'The weekly report''s keys the Overview tiles, the Monday mail and the window of weeks read, as stored in report, written by the scans_tile_reads trigger through tile_reads_of. Null on free scans and until backfilled.';
COMMENT ON COLUMN public.scans.came_from IS 'The page of ours the visitor came from: a path, never a full address.';
COMMENT ON COLUMN public.scans.first_page IS 'How far the free first page is, and the page (src/lib/free-page/store.ts).';
CREATE INDEX idx_scans_domain ON public.scans USING btree (domain);
CREATE INDEX idx_scans_network_hash_created_at ON public.scans USING btree (network_hash, created_at DESC);
CREATE UNIQUE INDEX idx_scans_one_current_per_domain ON public.scans USING btree (domain) WHERE is_current;
CREATE UNIQUE INDEX idx_scans_one_first_page_per_domain ON public.scans USING btree (domain) WHERE ((tier = 'first_page'::text) AND (free_page_state IS NOT NULL) AND ((first_page ->> 'sentence'::text) IS NULL));
CREATE UNIQUE INDEX idx_scans_one_running_free_per_domain ON public.scans USING btree (domain) WHERE ((status = 'running'::text) AND (tier = 'free'::text) AND (network_hash IS NOT NULL));
CREATE UNIQUE INDEX idx_scans_one_running_per_network ON public.scans USING btree (network_hash) WHERE ((status = 'running'::text) AND (network_hash IS NOT NULL));
CREATE INDEX idx_scans_site_id ON public.scans USING btree (site_id);
CREATE UNIQUE INDEX scans_one_remeasure_per_pass ON public.scans USING btree (remeasure_of) WHERE (remeasure_of IS NOT NULL);
CREATE UNIQUE INDEX scans_one_weekly_per_site_week ON public.scans USING btree (site_id, week_start) WHERE (tier = 'weekly'::text);

CREATE FUNCTION public.report_md5(s public.scans) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select md5(s.report::text);
$$;

CREATE FUNCTION public.rescore_reports(p_after_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_after_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 25) RETURNS TABLE(id uuid, domain text, created_at timestamp with time zone, status text, score integer, drivers jsonb, report jsonb, report_md5 text, site_id uuid, is_current boolean)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select s.id, s.domain, s.created_at, s.status, s.score, s.drivers,
         s.report - 'previous' - 'previousColumns' - 'rescoredAt' - 'rescoredBy',
         md5(s.report::text), s.site_id, s.is_current
    from (select p.id
            from public.scans p
           where p.report is not null
             and (p_after_created_at is null or (p.created_at, p.id) > (p_after_created_at, p_after_id))
           order by p.created_at, p.id
           limit p_limit) page
    join public.scans s on s.id = page.id
   order by s.created_at, s.id;
$$;

CREATE FUNCTION public.rescore_scan(p_id uuid, p_md5 text, p_changes jsonb, p_score integer, p_status text, p_drivers jsonb, p_at text, p_by text) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  stored public.scans%rowtype;
  rewritten jsonb;
  change jsonb;
  target text[];
begin
  select * into stored from public.scans where id = p_id and md5(report::text) = p_md5 for update;
  if not found then
    return false;
  end if;
  rewritten := stored.report - 'previous' - 'previousColumns' - 'rescoredAt' - 'rescoredBy';
  for change in select value from jsonb_array_elements(p_changes) loop
    target := array(select jsonb_array_elements_text(change->'path'));
    if cardinality(target) = 0 and jsonb_typeof(change->'value') = 'object' then
      rewritten := change->'value';
    else
      rewritten := jsonb_set(rewritten, target, change->'value');
    end if;
    if rewritten is null or rewritten #> target is distinct from change->'value' then
      raise exception 'rescore_scan: change at % did not land on scan %', change->'path', p_id;
    end if;
  end loop;
  update public.scans set
    report = rewritten || jsonb_build_object(
      'previous', coalesce(stored.report->'previous', stored.report),
      'previousColumns', coalesce(stored.report->'previousColumns',
        jsonb_build_object('score', stored.score, 'status', stored.status, 'drivers', stored.drivers)),
      'rescoredAt', p_at,
      'rescoredBy', p_by),
    score = p_score,
    status = p_status,
    drivers = p_drivers
  where id = p_id;
  return true;
end;
$$;

CREATE FUNCTION public.save_publishing_settings(p_site_id uuid, p_veto_hours integer, p_publish_time time without time zone, p_timezone text, p_drafts jsonb) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  touched integer;
begin
  update public.sites set
    veto_hours = p_veto_hours,
    publish_time = p_publish_time,
    timezone = p_timezone
  where id = p_site_id;

  with rows as (
    select
      (entry ->> 'draft_id')::uuid as draft_id,
      (entry ->> 'veto_deadline')::timestamptz as veto_deadline,
      (entry ->> 'clear_told')::boolean as clear_told
    from jsonb_array_elements(coalesce(p_drafts, '[]'::jsonb)) as entry
  )
  update public.drafts set
    veto_deadline = rows.veto_deadline,
    -- Clearing the record holds the page until the customer has been told again on the pair now in force.
    told = case when rows.clear_told then null else drafts.told end
  from rows
  where drafts.id = rows.draft_id and drafts.site_id = p_site_id;

  get diagnostics touched = row_count;
  return touched;
end;
$$;

CREATE FUNCTION public.scan_activity(p_scan_id uuid) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when s.tier in ('free', 'first_page') and s.smoke then 'smoke'
    when s.tier in ('free', 'first_page') and public.is_test_domain(s.domain) then 'test'
    when s.tier in ('free', 'first_page') then 'free_scan'
    when s.tier = 'weekly' then 'weekly'
    when exists (
      select 1 from public.scans e
       where e.site_id = s.site_id and e.tier = 'deep' and e.id <> s.id and e.created_at < s.created_at
    ) then 'rescore'
    else 'onboarding'
  end
  from public.scans s
  where s.id = p_scan_id;
$$;

CREATE FUNCTION public.scan_ledger_cents(p_scan_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
    from public.fetches f
   where f.scan_id = p_scan_id and f.activity <> 'draft';
$$;

CREATE FUNCTION public.scans_cost_from_ledger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  new.cost_cents := new.carried_cents + public.scan_ledger_cents(new.id);
  return new;
end;
$$;

CREATE FUNCTION public.scans_tile_reads() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.tile_reads := public.tile_reads_of(new.report);
  return new;
end;
$$;

CREATE FUNCTION public.store_current_report(p_scan_id uuid, p_domain text, p_site_id uuid, p_tier text, p_status text, p_score integer, p_drivers jsonb, p_report jsonb, p_cost_cents numeric, p_stopped_reason text, p_correction_state text, p_supersedes_scan_id uuid, p_make_current boolean) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  -- 1. The row. A free pass adopts the row admission already inserted; a
  --    paid pass has none yet and inserts one under the id it was given.
  update public.scans set
    site_id            = coalesce(p_site_id, site_id),
    domain             = p_domain,
    tier               = p_tier,
    status             = p_status,
    score              = p_score,
    drivers            = p_drivers,
    report             = p_report,
    cost_cents         = p_cost_cents,
    finished_at        = now(),
    stopped_reason     = p_stopped_reason,
    correction_state   = p_correction_state,
    supersedes_scan_id = coalesce(p_supersedes_scan_id, supersedes_scan_id)
  where id = p_scan_id;

  if not found then
    insert into public.scans (
      id, site_id, domain, tier, status, score, drivers, report, cost_cents,
      finished_at, stopped_reason, correction_state, supersedes_scan_id
    ) values (
      p_scan_id, p_site_id, p_domain, p_tier, p_status, p_score, p_drivers, p_report,
      p_cost_cents, now(), p_stopped_reason, p_correction_state, p_supersedes_scan_id
    );
  end if;

  -- 2. The flip, in the one order the partial unique index permits: clear
  --    the domain's previous pointer, then set this row's. A pass that
  --    produced no report never reaches here, so a failed re-scan and a
  --    failed correction both leave the previous report untouched.
  if p_make_current then
    update public.scans set is_current = false
      where domain = p_domain and is_current and id <> p_scan_id;
    update public.scans set is_current = true where id = p_scan_id;
  end if;

  return p_scan_id;
end;
$$;

CREATE FUNCTION public.take_rate_limits(p_scopes text[], p_keys text[], p_window_s integer[], p_max integer[]) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  allowed boolean := true;
  taken integer;
begin
  for i in 1 .. coalesce(array_length(p_scopes, 1), 0) loop
    insert into public.rate_limits as r (scope, key, window_start, hits)
    values (
      p_scopes[i],
      p_keys[i],
      to_timestamp(floor(extract(epoch from now()) / p_window_s[i]) * p_window_s[i]),
      1
    )
    on conflict (scope, key, window_start) do update set hits = r.hits + 1
    returning r.hits into taken;
    allowed := allowed and taken <= p_max[i];
  end loop;

  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;

  return allowed;
end;
$$;

CREATE FUNCTION public.tile_reads_of(report jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when report is not null then coalesce(
    (select jsonb_object_agg(e.key, e.value)
       from jsonb_each(case when jsonb_typeof(report) = 'object' then report end) e
      where e.key in ('questions', 'serps', 'pageQuestions', 'ownRankedRows', 'ownRanked', 'prompts', 'aiAnswers',
                      'version', 'domain', 'verdict', 'robots', 'presence', 'rivalSizes', 'siteIssues',
                      'measuredCategory', 'locale')),
    '{}'::jsonb)
  end;
$$;

CREATE TABLE public.churned_contacts (
    email text NOT NULL,
    name text,
    churned_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text NOT NULL,
    CONSTRAINT churned_contacts_email_check CHECK ((email = lower(email))),
    CONSTRAINT churned_contacts_reason_check CHECK ((reason = 'account_deleted'::text)),
    CONSTRAINT churned_contacts_pkey PRIMARY KEY (email)
);
COMMENT ON TABLE public.churned_contacts IS 'Owner, 2026-11-15, #2706. Name and email of each deleted account, kept past the purge for a later owner-run invite. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.fetches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scan_id uuid NOT NULL,
    source text NOT NULL,
    cache_key text NOT NULL,
    policy_version integer NOT NULL,
    cost_cents numeric(12,4) NOT NULL,
    reserved_cents numeric(12,4) NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    duration_ms integer,
    billed_cents numeric(12,4),
    site_id uuid,
    activity text NOT NULL,
    draft_id uuid,
    outcome text NOT NULL,
    html_pruned_at timestamp with time zone,
    CONSTRAINT fetches_activity_known CHECK ((activity = ANY (ARRAY['free_scan'::text, 'onboarding'::text, 'weekly'::text, 'topup'::text, 'draft'::text, 'rescore'::text, 'smoke'::text, 'test'::text, 'box'::text]))),
    CONSTRAINT fetches_outcome_known CHECK ((outcome = ANY (ARRAY['ok'::text, 'failed'::text, 'timeout'::text]))),
    CONSTRAINT fetches_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.fetches IS 'The vendor-fetch ledger and cache: what each scan paid for, and what came back. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';
COMMENT ON COLUMN public.fetches.duration_ms IS 'Issue 877: elapsed milliseconds of the vendor call this row records — for an abandoned call, how long we waited. Null on rows written before it was recorded.';
COMMENT ON COLUMN public.fetches.billed_cents IS 'Issue 1408. What the vendor says it charged for this call, in US cents, read from its response. Null where the response carried no charge; never an estimate. cost_cents is the price-book figure the caps use.';
COMMENT ON COLUMN public.fetches.site_id IS 'Issue 1478. The site whose spend this is: the scan''s site, filled on insert. Null for a free scan; cost_site_day joins a free scan to the site provisioned from it.';
COMMENT ON COLUMN public.fetches.activity IS 'Issue 1478. Why the call was made: free_scan, onboarding, weekly, rescore (a deep pass after the site''s first), draft, smoke, test or box. Filled on insert from the scan unless the writer names it; a draft''s calls are named draft by their cost context.';
COMMENT ON COLUMN public.fetches.draft_id IS 'Issue 1478. The draft this call was made for, where one was written. A draft''s calls stay keyed to their grounding scan; this is what tells them from the pass''s own.';
COMMENT ON COLUMN public.fetches.outcome IS 'Issue 1478. ok, failed or timeout, read from the stored payload on insert. A failed call the vendor bills is still a failed call.';
CREATE INDEX idx_fetches_cache_read ON public.fetches USING btree (source, cache_key, policy_version, created_at DESC);
CREATE INDEX idx_fetches_created_at ON public.fetches USING btree (created_at DESC);
CREATE INDEX idx_fetches_draft_id ON public.fetches USING btree (draft_id) WHERE (draft_id IS NOT NULL);
CREATE INDEX idx_fetches_html_due ON public.fetches USING btree (created_at) WHERE ((html_pruned_at IS NULL) AND (source = ANY (ARRAY['egress.safeFetch'::text, 'on_page/instant_pages'::text])));
CREATE INDEX idx_fetches_scan_id ON public.fetches USING btree (scan_id);
CREATE INDEX idx_fetches_site_day ON public.fetches USING btree (site_id, created_at);
CREATE INDEX idx_fetches_utc_day ON public.fetches USING btree ((((created_at AT TIME ZONE 'utc'::text))::date));

CREATE TABLE public.sites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text,
    category text,
    competitors jsonb DEFAULT '[]'::jsonb NOT NULL,
    veto_hours integer DEFAULT 24 NOT NULL,
    publish_time time without time zone DEFAULT '09:00:00'::time without time zone NOT NULL,
    voice_text text,
    do_not_claim jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    timezone text,
    provisioned_from_scan_id uuid,
    hosted_serving_ends_at timestamp with time zone,
    hosting_end_notice_at timestamp with time zone,
    hosting_end_reminder_at timestamp with time zone,
    publishing_enabled boolean DEFAULT true NOT NULL,
    setup_completed_at timestamp with time zone,
    setup_released_at timestamp with time zone,
    setup_released_reason text,
    setup_reminders_sent integer DEFAULT 0 NOT NULL,
    setup_stage text,
    setup_stage_times jsonb DEFAULT '{}'::jsonb NOT NULL,
    voice_edited_at timestamp with time zone,
    setup_step text,
    market jsonb,
    tracked_prompts jsonb,
    country text,
    language text,
    writing_voice text,
    setup_done_mail_sent_at timestamp with time zone,
    connected_mail_sent_at timestamp with time zone,
    is_test boolean DEFAULT false NOT NULL,
    CONSTRAINT sites_competitors_max_5 CHECK ((jsonb_array_length(competitors) <= 5)),
    CONSTRAINT sites_locale_shape CHECK ((((country IS NULL) AND (language IS NULL)) OR ((country ~ '^[A-Z]{2}$'::text) AND (language ~ '^[a-z]{2}$'::text)))),
    CONSTRAINT sites_market_is_object CHECK (((market IS NULL) OR (jsonb_typeof(market) = 'object'::text))),
    CONSTRAINT sites_release_is_whole CHECK (((setup_released_at IS NULL) = (setup_released_reason IS NULL))),
    CONSTRAINT sites_setup_released_reason_check CHECK ((setup_released_reason = ANY (ARRAY['completed'::text, 'degraded'::text, 'failed'::text, 'deadline'::text]))),
    CONSTRAINT sites_setup_reminders_sent_check CHECK (((setup_reminders_sent >= 0) AND (setup_reminders_sent <= 3))),
    CONSTRAINT sites_tracked_prompts_is_object CHECK (((tracked_prompts IS NULL) OR (jsonb_typeof(tracked_prompts) = 'object'::text))),
    CONSTRAINT sites_veto_hours_floor CHECK ((veto_hours >= 24)),
    CONSTRAINT sites_writing_voice_known CHECK (((writing_voice IS NULL) OR (writing_voice = ANY (ARRAY['ours'::text, 'guide'::text, 'short'::text])))),
    CONSTRAINT sites_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.sites.provisioned_from_scan_id IS 'The free report the purchase was begun from, where there was one. Null for a scanless purchase (REQ-021 c6, c7).';
COMMENT ON COLUMN public.sites.hosted_serving_ends_at IS 'The day hosted serving stops: paid_through + HOSTED_RETENTION_DAYS, stamped at access end and cleared on resume. Null while access is live (REQ-076 c10).';
COMMENT ON COLUMN public.sites.hosting_end_notice_at IS 'When the notice sent at the moment access ended was sent. Null means it has not been (REQ-076 c11).';
COMMENT ON COLUMN public.sites.hosting_end_reminder_at IS 'When the reminder sent HOSTING_END_REMINDER_DAYS before serving stops was sent. Null means it has not been (REQ-076 c11).';
COMMENT ON COLUMN public.sites.setup_stage_times IS 'When each named deep-pass stage began, keyed by the handle in src/lib/scan/stages.ts. Written by runDeepPass''s recordStage; read by the waiting screen, which subtracts consecutive entries to state a finished stage''s elapsed time (UI-SPEC S11).';
COMMENT ON COLUMN public.sites.voice_edited_at IS 'When the customer last wrote their brand voice themselves, at setup or in settings. Null while the voice is still whatever the site profile derived, which is the only state in which a refresh may overwrite sites.voice_text (SPEC.md §5, 2026-09-12).';
COMMENT ON COLUMN public.sites.setup_step IS 'SPEC §5 (2026-09-20, #922): the five-step setup step this founder last left, one of the handles in src/app/(account)/setup/steps.ts. Written by each step''s save; read only to reopen /setup where the founder stopped. Null until a step is left. Never a completion predicate — sites.setup_completed_at is that.';
COMMENT ON COLUMN public.sites.market IS 'The market and rivals ReachKit concluded for this site, with a reason for each, the pending conclusion the stability rule holds, and the founder''s overrides (#1185, SPEC §0/§5/§6 D28). sites.category and sites.competitors follow it unless the founder overrode them.';
COMMENT ON COLUMN public.sites.tracked_prompts IS 'The buyer prompts this site''s weekly pass asks the AI engines, generated from sites.market, with when each was added and the rotations made (#1162, SPEC §6 D19/D33). Each week''s answers are in that week''s scans.report.';
COMMENT ON COLUMN public.sites.country IS 'The country this site is measured in, ISO 3166-1 alpha-2 (#1311, SPEC §6 D66). Null until a pass reads it or setup asks; set together with sites.language.';
COMMENT ON COLUMN public.sites.language IS 'The language this site is measured and written in, ISO 639-1 (#1311, SPEC §6 D66).';
COMMENT ON COLUMN public.sites.writing_voice IS 'The voice the customer fixed for their pages in Settings (#1390, SPEC §7): ours, guide or short. Null leaves the choice to ReachKit, page by page.';
CREATE INDEX idx_sites_setup_incomplete ON public.sites USING btree (created_at) WHERE (setup_completed_at IS NULL);
CREATE INDEX sites_hosted_serving_ends_at_idx ON public.sites USING btree (hosted_serving_ends_at);
CREATE UNIQUE INDEX sites_one_per_user ON public.sites USING btree (user_id);

CREATE VIEW public.cost_site_day WITH (security_invoker='true') AS
 SELECT ((f.created_at AT TIME ZONE 'utc'::text))::date AS day,
    COALESCE(f.site_id, provisioned.id) AS site_id,
        CASE
            WHEN (COALESCE(f.site_id, provisioned.id) IS NOT NULL) THEN NULL::text
            WHEN s.smoke THEN 'smoke'::text
            WHEN public.is_test_domain(s.domain) THEN 'test'::text
            WHEN (f.activity = 'box'::text) THEN 'box'::text
            ELSE 'free'::text
        END AS segment,
        CASE
            WHEN (f.source ~~ 'egress.%'::text) THEN 'own'::text
            WHEN (POSITION(('/'::text) IN (f.source)) > 0) THEN 'dataforseo'::text
            ELSE 'anthropic'::text
        END AS vendor,
    f.activity,
    (count(*))::integer AS calls,
    (sum(f.cost_cents))::numeric(12,4) AS estimated_cents,
    (sum(f.billed_cents))::numeric(12,4) AS billed_cents,
    (count(f.billed_cents))::integer AS billed_calls,
    (sum(COALESCE(f.billed_cents, f.cost_cents)))::numeric(12,4) AS judged_cents,
    (count(*) FILTER (WHERE (f.outcome = 'failed'::text)))::integer AS failed_calls,
    (count(*) FILTER (WHERE (f.outcome = 'timeout'::text)))::integer AS timeout_calls
   FROM ((public.fetches f
     JOIN public.scans s ON ((s.id = f.scan_id)))
     LEFT JOIN LATERAL ( SELECT p.id
           FROM public.sites p
          WHERE ((f.site_id IS NULL) AND (p.provisioned_from_scan_id = f.scan_id))
          ORDER BY p.created_at
         LIMIT 1) provisioned ON (true))
  GROUP BY (((f.created_at AT TIME ZONE 'utc'::text))::date), COALESCE(f.site_id, provisioned.id),
        CASE
            WHEN (COALESCE(f.site_id, provisioned.id) IS NOT NULL) THEN NULL::text
            WHEN s.smoke THEN 'smoke'::text
            WHEN public.is_test_domain(s.domain) THEN 'test'::text
            WHEN (f.activity = 'box'::text) THEN 'box'::text
            ELSE 'free'::text
        END,
        CASE
            WHEN (f.source ~~ 'egress.%'::text) THEN 'own'::text
            WHEN (POSITION(('/'::text) IN (f.source)) > 0) THEN 'dataforseo'::text
            ELSE 'anthropic'::text
        END, f.activity;
COMMENT ON VIEW public.cost_site_day IS 'Issue 1478. The ledger per UTC day, per site or named segment (free, smoke, test, box), per vendor and activity: estimated beside billed. A free scan''s spend is the site''s it was provisioned into.';

CREATE TABLE public.destinations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid NOT NULL,
    kind text NOT NULL,
    health text DEFAULT 'ok'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    health_reason text,
    health_changed_at timestamp with time zone DEFAULT now() NOT NULL,
    broken_mail_sent_at timestamp with time zone,
    last_checked_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    hostname text,
    hostname_state text,
    hostname_checked_at timestamp with time zone,
    search_verification jsonb,
    CONSTRAINT destinations_health_check CHECK ((health = ANY (ARRAY['ok'::text, 'expired'::text, 'error'::text]))),
    CONSTRAINT destinations_health_reason_check CHECK ((health_reason = ANY (ARRAY['never_connected'::text, 'dns_unset'::text, 'dns_elsewhere'::text, 'credentials_expired'::text, 'credentials_invalid'::text, 'unreachable'::text, 'destination_rejected'::text, 'cannot_publish'::text]))),
    CONSTRAINT destinations_hostname_state_check CHECK ((hostname_state = ANY (ARRAY['pending_dns'::text, 'live'::text]))),
    CONSTRAINT destinations_kind_check CHECK ((kind = ANY (ARRAY['hosted'::text, 'wordpress'::text]))),
    CONSTRAINT destinations_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.destinations.health_reason IS 'BUILD §9 / ADR-086 — what the last check concluded. Selects the written line and the action; never widens `health`, which stays §10''s three states.';
COMMENT ON COLUMN public.destinations.deleted_at IS 'BUILD §9 — disconnect sets this and nulls `config`; the row and every publication pointing at it survive (ADR-080: neither may be tidied away).';
COMMENT ON COLUMN public.destinations.hostname IS 'SPEC §5 (2026-09-12) — `<label>.<customer-domain>`: the host the customer CNAMEs, the host added to the project''s domain list, and the host the edge resolves. Null for a destination that serves at no host of its own.';
COMMENT ON COLUMN public.destinations.hostname_state IS 'SPEC §5 (2026-09-12) — what the project''s domain list says: `pending_dns` reads as "waiting for DNS", `live` reads as "live". Two members, because the customer reads two words.';
COMMENT ON COLUMN public.destinations.search_verification IS 'The hosted host''s Search Console and Bing Webmaster standing (issue 1553): meta token, account, verified and sitemap dates.';
CREATE UNIQUE INDEX destinations_one_live_hostname ON public.destinations USING btree (lower(hostname)) WHERE ((deleted_at IS NULL) AND (hostname IS NOT NULL));
COMMENT ON INDEX public.destinations_one_live_hostname IS 'SPEC §5 — a hostname is claimed by at most one live destination, so the edge''s Host lookup has exactly one answer. A soft-deleted row is out of the index.';
CREATE UNIQUE INDEX destinations_one_live_per_site ON public.destinations USING btree (site_id) WHERE (deleted_at IS NULL);
COMMENT ON INDEX public.destinations_one_live_per_site IS 'BUILD §9 — one live destination per site. A soft-deleted row (deleted_at not null) is out of the index, so disconnect-then-connect is an ordinary customer action.';
CREATE INDEX idx_destinations_site_id ON public.destinations USING btree (site_id);

CREATE TABLE public.domain_blocks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    domain text NOT NULL,
    blocked_at timestamp with time zone DEFAULT now() NOT NULL,
    note text NOT NULL,
    CONSTRAINT domain_blocks_domain_check CHECK ((domain = lower(domain))),
    CONSTRAINT domain_blocks_domain_key UNIQUE (domain),
    CONSTRAINT domain_blocks_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.domain_blocks IS 'Domains refused a scan, one row per written request (REQ-002 c4). dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.draft_days (
    site_id uuid NOT NULL,
    publish_date date NOT NULL,
    outcome text,
    reason text,
    decided_at timestamp with time zone,
    missing_alerted_at timestamp with time zone,
    stall_alerted_at timestamp with time zone,
    started_at timestamp with time zone,
    CONSTRAINT draft_days_outcome_known CHECK (((outcome IS NULL) OR (outcome = ANY (ARRAY['drafted'::text, 'no_page'::text, 'failed'::text])))),
    CONSTRAINT draft_days_pkey PRIMARY KEY (site_id, publish_date)
);
COMMENT ON TABLE public.draft_days IS 'One row per site and publish date (issue 1455): how the draft tick''s due hour ended and why, and when the owner was told the publish time passed with no draft. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';
COMMENT ON COLUMN public.draft_days.stall_alerted_at IS 'When the owner was told the site has had no page delivered since this date; claimed once, while null.';
COMMENT ON COLUMN public.draft_days.started_at IS 'When the day''s job first began work on the date; claimed once, while null.';

CREATE TABLE public.drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    opportunity_id uuid NOT NULL,
    site_id uuid NOT NULL,
    state text NOT NULL,
    title text,
    body_md text,
    meta jsonb,
    grounded_fact jsonb,
    cost_cents numeric(12,4) DEFAULT 0 NOT NULL,
    scheduled_for date,
    veto_deadline timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attribution text,
    hard_rule_attempts smallint DEFAULT 0 NOT NULL,
    rule_failures jsonb,
    claim_check jsonb,
    transitions jsonb DEFAULT '[]'::jsonb NOT NULL,
    publishable_since timestamp with time zone,
    hard_rules_passed boolean DEFAULT false NOT NULL,
    told jsonb,
    veto_token_hash text,
    veto_token_expires_at timestamp with time zone,
    carried_cents numeric(12,4) DEFAULT 0 NOT NULL,
    CONSTRAINT drafts_hard_rule_attempts_bounded CHECK (((hard_rule_attempts >= 0) AND (hard_rule_attempts <= 2))),
    CONSTRAINT drafts_state_closed CHECK ((state = ANY (ARRAY['planned'::text, 'generating'::text, 'in_review'::text, 'approved'::text, 'publishing'::text, 'published'::text, 'skipped'::text, 'failed'::text, 'needs_attention'::text, 'unpublished'::text]))),
    CONSTRAINT drafts_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.drafts.carried_cents IS 'Issue 1478. On a draft written before 2026-10-17, the part of its figure no ledger row could be matched to. cost_cents = carried_cents + the ledger.';
CREATE UNIQUE INDEX drafts_one_per_site_per_date ON public.drafts USING btree (site_id, scheduled_for) WHERE (scheduled_for IS NOT NULL);
CREATE INDEX idx_drafts_opportunity_id ON public.drafts USING btree (opportunity_id);
CREATE INDEX idx_drafts_publishable ON public.drafts USING btree (site_id, state, publishable_since);
CREATE INDEX idx_drafts_site_state ON public.drafts USING btree (site_id, state);
CREATE UNIQUE INDEX idx_drafts_veto_token_hash ON public.drafts USING btree (veto_token_hash) WHERE (veto_token_hash IS NOT NULL);

CREATE TABLE public.email_suppressions (
    email text NOT NULL,
    cause text NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_suppressions_cause_check CHECK ((cause = ANY (ARRAY['opt_out'::text, 'subscribed'::text, 'bounced'::text, 'complained'::text]))),
    CONSTRAINT email_suppressions_email_check CHECK ((email = lower(email))),
    CONSTRAINT email_suppressions_pkey PRIMARY KEY (email)
);
COMMENT ON TABLE public.email_suppressions IS 'Addresses that must not be mailed — an opt-out, or an address that subscribed. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.fact_changes (
    site_id uuid NOT NULL,
    set_key text NOT NULL,
    kind text NOT NULL,
    unit text NOT NULL,
    old jsonb NOT NULL,
    was text NOT NULL,
    now text NOT NULL,
    source_url text NOT NULL,
    read_at timestamp with time zone NOT NULL,
    scan_id uuid NOT NULL,
    applied_at timestamp with time zone,
    pages jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fact_changes_kind CHECK ((kind = ANY (ARRAY['price'::text, 'count'::text, 'offering'::text, 'rival'::text]))),
    CONSTRAINT fact_changes_pages_array CHECK ((jsonb_typeof(pages) = 'array'::text)),
    CONSTRAINT fact_changes_pkey PRIMARY KEY (site_id, set_key)
);
COMMENT ON TABLE public.fact_changes IS 'One row per site and changed fact: the figures its live pages stated, the sentence now true, and each page''s correction or why it was left (SPEC §7, owner rulings 2026-12-04).';

CREATE TABLE public.fetch_facts (
    fetch_id uuid NOT NULL,
    scan_id uuid NOT NULL,
    facts_version text NOT NULL,
    facts jsonb NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fetch_facts_pkey PRIMARY KEY (fetch_id)
);
COMMENT ON TABLE public.fetch_facts IS 'Facts the re-score reads off one fetches row, keyed to the extractor code by facts_version. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
CREATE INDEX idx_fetch_facts_scan_id ON public.fetch_facts USING btree (scan_id);

CREATE TABLE public.fetch_text (
    fetch_id uuid NOT NULL,
    scan_id uuid NOT NULL,
    text_version text NOT NULL,
    url text NOT NULL,
    read_at text NOT NULL,
    rendered boolean NOT NULL,
    document boolean NOT NULL,
    text text NOT NULL,
    examples jsonb NOT NULL,
    questions jsonb NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fetch_text_pkey PRIMARY KEY (fetch_id)
);
COMMENT ON TABLE public.fetch_text IS 'Text the grounding reads off one fetches row, keyed to the extractor code by text_version. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
CREATE INDEX idx_fetch_text_scan_id ON public.fetch_text USING btree (scan_id);

CREATE TABLE public.site_profiles (
    domain text NOT NULL,
    site_name text,
    products jsonb DEFAULT '[]'::jsonb NOT NULL,
    claims jsonb DEFAULT '[]'::jsonb NOT NULL,
    voice jsonb,
    inventory jsonb DEFAULT '[]'::jsonb NOT NULL,
    pages_read integer DEFAULT 0 NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL,
    logo_image bytea,
    logo_type text,
    knowledge jsonb DEFAULT '{}'::jsonb NOT NULL,
    main_site jsonb,
    logo_full_image bytea,
    logo_full_type text,
    logo_full_source text,
    logo_full_tone text,
    CONSTRAINT site_profiles_inventory_max_100 CHECK ((jsonb_array_length(inventory) <= 100)),
    CONSTRAINT site_profiles_knowledge_bounded CHECK ((pg_column_size(knowledge) <= 1048576)),
    CONSTRAINT site_profiles_knowledge_is_object CHECK ((jsonb_typeof(knowledge) = 'object'::text)),
    CONSTRAINT site_profiles_logo_full_size CHECK (((logo_full_image IS NULL) OR (octet_length(logo_full_image) <= 65536))),
    CONSTRAINT site_profiles_logo_full_tone CHECK (((logo_full_tone IS NULL) OR (logo_full_tone = ANY (ARRAY['light'::text, 'dark'::text])))),
    CONSTRAINT site_profiles_logo_full_type CHECK (((logo_full_type IS NULL) OR (logo_full_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/gif'::text, 'image/webp'::text, 'image/x-icon'::text, 'image/svg+xml'::text])))),
    CONSTRAINT site_profiles_logo_full_whole CHECK ((((logo_full_image IS NULL) = (logo_full_type IS NULL)) AND ((logo_full_image IS NULL) = (logo_full_source IS NULL)) AND ((logo_full_image IS NULL) = (logo_full_tone IS NULL)))),
    CONSTRAINT site_profiles_logo_size CHECK (((logo_image IS NULL) OR (octet_length(logo_image) <= 65536))),
    CONSTRAINT site_profiles_logo_type CHECK (((logo_type IS NULL) OR (logo_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/gif'::text, 'image/webp'::text, 'image/x-icon'::text, 'image/svg+xml'::text])))),
    CONSTRAINT site_profiles_logo_whole CHECK (((logo_image IS NULL) = (logo_type IS NULL))),
    CONSTRAINT site_profiles_main_site_object CHECK (((main_site IS NULL) OR (jsonb_typeof(main_site) = 'object'::text))),
    CONSTRAINT site_profiles_pages_read_non_negative CHECK ((pages_read >= 0)),
    CONSTRAINT site_profiles_pkey PRIMARY KEY (domain)
);
COMMENT ON TABLE public.site_profiles IS 'What ReachKit has read of one domain''s own site: the page inventory with a purpose per page, the site name, its products and claims, and the derived brand-voice summary. Written by the scan pipeline''s reading_your_site stage at every tier (SPEC.md §2, §12 ruling 8, 2026-09-12); read by onboarding, settings, drafting and cross-linking. Derived throughout — the voice the customer confirmed is sites.voice_text, never this row.';
COMMENT ON COLUMN public.site_profiles.voice IS 'The VoiceSummary the model read off the site: tone, person, vocabulary, claims to keep, claims to avoid, and `text`, the paragraph rendering shown at setup. Null where the crawl read the site but the model call did not come back — a degraded profile still carries its inventory.';
COMMENT ON COLUMN public.site_profiles.inventory IS 'Up to 100 InventoryRow values (src/lib/site-profile/types.ts): url, title, h1 and one purpose from pricing/about/features/product/blog/contact/legal/other. Only pages actually fetched and parsed appear — a site of fewer pages records what it has, never a padded row.';
COMMENT ON COLUMN public.site_profiles.logo_image IS 'The site''s own logo as the free scan read it (#1069): the first usable of apple-touch-icon, a large icon, og:logo / a square og:image, or the header''s logo image. Null draws a first-letter tile.';
COMMENT ON COLUMN public.site_profiles.logo_type IS 'The picture format sniffed from logo_image''s own first bytes, served as its Content-Type.';
COMMENT ON COLUMN public.site_profiles.main_site IS 'What the scan read of the main site (#1511): its canonical home, its own Organization @id/name/logo, the profiles it links to, and whether its own pages link each content host.';
COMMENT ON COLUMN public.site_profiles.logo_full_image IS 'The site''s full brand logo as the free scan read it, kept only when it names the company and is legible. Null draws the mark in logo_image.';
COMMENT ON COLUMN public.site_profiles.logo_full_tone IS 'light: the artwork needs a dark tile; dark: a light tile.';

CREATE VIEW public.free_scan_listing WITH (security_invoker='true') AS
 SELECT DISTINCT ON (s.domain) s.domain,
    COALESCE(NULLIF(btrim(p.site_name), ''::text), s.domain) AS company,
    lower(COALESCE(NULLIF(btrim(p.site_name), ''::text), s.domain)) AS company_key,
    c.score,
    s.listing_category AS category,
    COALESCE(s.finished_at, s.created_at) AS scanned_at,
    (p.logo_image IS NOT NULL) AS has_logo,
    p.logo_full_tone
   FROM ((public.scans s
     LEFT JOIN public.site_profiles p ON ((p.domain = s.domain)))
     LEFT JOIN public.scans c ON (((c.domain = s.domain) AND c.is_current)))
  WHERE ((s.tier = 'free'::text) AND (s.status = ANY (ARRAY['done'::text, 'degraded'::text])) AND (s.report IS NOT NULL) AND (s.stopped_reason <> 'site_unreadable'::text) AND (NOT (EXISTS ( SELECT 1
           FROM public.domain_blocks b
          WHERE (b.domain = s.domain)))))
  ORDER BY s.domain, COALESCE(s.finished_at, s.created_at) DESC;
COMMENT ON VIEW public.free_scan_listing IS 'The free-scans gallery (/scans) and the landing strip: each domain''s newest finished free scan, never a removed (domain_blocks) or unreadable site. Read by dbAdmin() only (#1069, SPEC §2).';

CREATE TABLE public.job_days (
    job_id text NOT NULL,
    day date NOT NULL,
    site_id uuid,
    invocations bigint DEFAULT 0 NOT NULL,
    cpu_ms bigint DEFAULT 0 NOT NULL,
    wall_ms bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public.job_days IS 'Each job''s invocations, CPU ms and wall ms per UTC day and site, added by job_days_add. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';
CREATE INDEX job_days_day_idx ON public.job_days USING btree (day);
CREATE UNIQUE INDEX job_days_key ON public.job_days USING btree (job_id, day, site_id) NULLS NOT DISTINCT;

CREATE TABLE public.job_error_mails (
    job_id text NOT NULL,
    error_name text NOT NULL,
    day date NOT NULL,
    mailed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT job_error_mails_pkey PRIMARY KEY (job_id, error_name, day)
);
COMMENT ON TABLE public.job_error_mails IS 'One row per job, error class and Berlin day the owner was mailed about (issue 1958), claimed by the job runner. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.job_runs (
    job_id text NOT NULL,
    last_run_at timestamp with time zone NOT NULL,
    last_outcome text NOT NULL,
    stale_alerted_at timestamp with time zone,
    CONSTRAINT job_runs_outcome_known CHECK ((last_outcome = ANY (ARRAY['ran'::text, 'skipped'::text, 'stopped'::text, 'degraded'::text, 'failed'::text]))),
    CONSTRAINT job_runs_pkey PRIMARY KEY (job_id)
);
COMMENT ON TABLE public.job_runs IS 'The job heartbeat (issue #799): each job''s last run and outcome, written by the job runner and read by the stale-job alert. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scan_id uuid NOT NULL,
    email text NOT NULL,
    converted_at timestamp with time zone,
    domain text NOT NULL,
    sequence_state text,
    sequence_started_at timestamp with time zone,
    next_touch_at timestamp with time zone,
    touch_count integer DEFAULT 0 NOT NULL,
    dropped_at timestamp with time zone,
    page_delivered_at timestamp with time zone,
    first_page_state text DEFAULT 'pending'::text NOT NULL,
    first_page_first_attempt_at timestamp with time zone,
    first_page_attempts integer DEFAULT 0 NOT NULL,
    first_page_failure text,
    deadline_mails jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT leads_first_page_state_check CHECK ((first_page_state = ANY (ARRAY['pending'::text, 'written'::text, 'sent'::text, 'notice_sent'::text, 'abandoned'::text]))),
    CONSTRAINT leads_sequence_state_check CHECK ((sequence_state = ANY (ARRAY['waiting'::text, 'running'::text, 'finished'::text, 'dropped'::text, 'stopped'::text]))),
    CONSTRAINT leads_pkey PRIMARY KEY (id)
);
CREATE INDEX idx_leads_due_touches ON public.leads USING btree (sequence_state, next_touch_at);
CREATE UNIQUE INDEX idx_leads_one_per_scan_and_address ON public.leads USING btree (scan_id, lower(email));
CREATE UNIQUE INDEX idx_leads_one_sequence_per_address_domain ON public.leads USING btree (lower(email), domain) WHERE (sequence_state IS NOT NULL);
CREATE INDEX idx_leads_release_order ON public.leads USING btree (lower(email), page_delivered_at);
CREATE INDEX idx_leads_scan_id ON public.leads USING btree (scan_id);

CREATE TABLE public.market_changes (
    site_id uuid NOT NULL,
    week_start date NOT NULL,
    scan_id uuid NOT NULL,
    changes jsonb,
    CONSTRAINT market_changes_array CHECK (((changes IS NULL) OR (jsonb_typeof(changes) = 'array'::text))),
    CONSTRAINT market_changes_pkey PRIMARY KEY (site_id, week_start)
);
COMMENT ON TABLE public.market_changes IS 'One row per site and week: the market changes its weekly pass recorded, each reported by two independent publishers within 30 days (SPEC §6, owner ruling 90). Null changes: the week was not measured.';

CREATE TABLE public.offer_spots (
    place integer NOT NULL,
    user_id uuid NOT NULL,
    subscription_id text NOT NULL,
    taken_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT offer_spots_place_check CHECK (((place >= 1) AND (place <= 50))),
    CONSTRAINT offer_spots_pkey PRIMARY KEY (subscription_id)
);
COMMENT ON TABLE public.offer_spots IS 'The founder places: one row per place a paid checkout took, never freed. No FK to users so the purge frees nothing. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
CREATE UNIQUE INDEX offer_spots_place_held_key ON public.offer_spots USING btree (place);
CREATE INDEX offer_spots_user_id_idx ON public.offer_spots USING btree (user_id);

CREATE TABLE public.opportunities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid NOT NULL,
    scan_id uuid NOT NULL,
    type text NOT NULL,
    family text NOT NULL,
    target_query text,
    volume integer,
    evidence jsonb NOT NULL,
    proposed_slug text,
    title text,
    effort numeric(3,2) NOT NULL,
    fit_band text,
    acceptance jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_ref text NOT NULL,
    status_changed_at timestamp with time zone DEFAULT now() NOT NULL,
    cluster_key text,
    absorbed_queries text[] DEFAULT '{}'::text[] NOT NULL,
    ready boolean DEFAULT false NOT NULL,
    unready_reason text DEFAULT 'not_assessed'::text,
    business_fit smallint,
    source text,
    rest_until timestamp with time zone,
    page_type text,
    planned_for date,
    plan_place smallint,
    plan_write_as text,
    plan_reason jsonb,
    stopped boolean DEFAULT false NOT NULL,
    CONSTRAINT opportunities_business_fit_range CHECK (((business_fit IS NULL) OR ((business_fit >= 0) AND (business_fit <= 3)))),
    CONSTRAINT opportunities_cluster_key_nonempty CHECK (((cluster_key IS NULL) OR (btrim(cluster_key) <> ''::text))),
    CONSTRAINT opportunities_effort_unit_interval CHECK (((effort >= (0)::numeric) AND (effort <= (1)::numeric))),
    CONSTRAINT opportunities_evidence_family_agrees CHECK (((evidence ->> 'family'::text) = family)),
    CONSTRAINT opportunities_family_closed CHECK ((family = ANY (ARRAY['write'::text, 'improve'::text, 'fix'::text, 'earn'::text]))),
    CONSTRAINT opportunities_family_matches_type CHECK ((((type = ANY (ARRAY['answer_page'::text, 'keyword_page'::text, 'comparison_page'::text, 'format_page'::text])) AND (family = 'write'::text)) OR ((type = ANY (ARRAY['expand_page'::text, 'answerable_page'::text, 'refresh_page'::text])) AND (family = 'improve'::text)) OR ((type = ANY (ARRAY['unblock'::text, 'fix_page'::text])) AND (family = 'fix'::text)) OR ((type = 'listed_page'::text) AND (family = 'earn'::text)))),
    CONSTRAINT opportunities_fit_band_closed CHECK (((fit_band IS NULL) OR (fit_band = ANY (ARRAY['winnable'::text, 'reach'::text, 'not-yet'::text])))),
    CONSTRAINT opportunities_fit_band_iff_not_fix CHECK (((family = 'fix'::text) = (fit_band IS NULL))),
    CONSTRAINT opportunities_page_type_closed CHECK (((page_type IS NULL) OR (page_type = ANY (ARRAY['product'::text, 'market_comparison'::text, 'answer'::text])))),
    CONSTRAINT opportunities_plan_reason_shape CHECK (((plan_reason IS NULL) OR ((plan_place IS NOT NULL) AND (jsonb_typeof(plan_reason) = 'object'::text) AND (jsonb_typeof((plan_reason -> 'points'::text)) = 'number'::text) AND (jsonb_typeof((plan_reason -> 'parts'::text)) = 'array'::text)))),
    CONSTRAINT opportunities_ready_iff_no_reason CHECK ((ready = (unready_reason IS NULL))),
    CONSTRAINT opportunities_slug_iff_publishes CHECK (((family = ANY (ARRAY['write'::text, 'earn'::text])) = (proposed_slug IS NOT NULL))),
    CONSTRAINT opportunities_source_closed CHECK (((source IS NULL) OR (source = ANY (ARRAY['ai_gap'::text, 'product'::text, 'problem'::text, 'category'::text, 'best_x'::text, 'earned'::text])))),
    CONSTRAINT opportunities_status_check CHECK ((status = ANY (ARRAY['open'::text, 'queued'::text, 'done'::text, 'dismissed'::text]))),
    CONSTRAINT opportunities_target_query_iff_not_fix CHECK (((family = 'fix'::text) = (target_query IS NULL))),
    CONSTRAINT opportunities_type_closed CHECK ((type = ANY (ARRAY['answer_page'::text, 'keyword_page'::text, 'comparison_page'::text, 'format_page'::text, 'expand_page'::text, 'answerable_page'::text, 'refresh_page'::text, 'unblock'::text, 'fix_page'::text, 'listed_page'::text]))),
    CONSTRAINT opportunities_unready_reason_closed CHECK (((unready_reason IS NULL) OR (unready_reason = ANY (ARRAY['not_assessed'::text, 'cluster_suppressed'::text, 'url_retired'::text, 'keyword_gate'::text, 'format_not_allowed'::text, 'no_grounding_fact'::text, 'outsized'::text, 'destination_cannot_address'::text, 'already_covered'::text, 'low_fit'::text, 'resting'::text, 'no_intent'::text, 'out_of_reach'::text, 'fit_unscored'::text])))),
    CONSTRAINT opportunities_week_plan_shape CHECK ((((plan_place IS NULL) AND (planned_for IS NULL) AND (plan_write_as IS NULL)) OR ((plan_place IS NOT NULL) AND (plan_place >= 0) AND ((plan_write_as IS NULL) OR (plan_write_as = ANY (ARRAY['listicle'::text, 'how_to'::text, 'qa'::text, 'documentation'::text, 'offering'::text])))))),
    CONSTRAINT opportunities_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.opportunities.business_fit IS 'SPEC §0 business fit, 0–3, judged once by the pass that derived or last read the row. Null: not judged.';
COMMENT ON COLUMN public.opportunities.source IS 'Where the topic came from (SPEC §6): ai_gap, product, problem, category, best_x or earned (a search Search Console measured).';
COMMENT ON COLUMN public.opportunities.rest_until IS 'SPEC §7 (D26, issue 1179): the topic is not offered for a day before this moment. Null or past: not resting.';
COMMENT ON COLUMN public.opportunities.page_type IS 'SPEC §7 honesty by page type (2026-09-29, D20): product, market_comparison or answer. Null: no new page, or not yet stored.';
CREATE INDEX idx_opportunities_scan_id ON public.opportunities USING btree (scan_id);
CREATE UNIQUE INDEX opportunities_open_cluster_uniq ON public.opportunities USING btree (site_id, cluster_key) WHERE ((status = ANY (ARRAY['open'::text, 'queued'::text])) AND (family <> 'fix'::text));
CREATE UNIQUE INDEX opportunities_open_target_uniq ON public.opportunities USING btree (site_id, type, COALESCE(target_query, ''::text), target_ref) WHERE (status = ANY (ARRAY['open'::text, 'queued'::text]));
CREATE INDEX opportunities_site_ready_idx ON public.opportunities USING btree (site_id) WHERE (ready AND (status = 'open'::text));
CREATE INDEX opportunities_site_status_changed_idx ON public.opportunities USING btree (site_id, status_changed_at DESC);
CREATE INDEX opportunities_site_status_idx ON public.opportunities USING btree (site_id, status);
CREATE INDEX opportunities_week_plan_idx ON public.opportunities USING btree (site_id, plan_place) WHERE (plan_place IS NOT NULL);

CREATE TABLE public.ops_events (
    id bigint GENERATED ALWAYS AS IDENTITY,
    at timestamp with time zone DEFAULT now() NOT NULL,
    kind text NOT NULL,
    read text NOT NULL,
    site_id uuid,
    code text NOT NULL,
    CONSTRAINT ops_events_code_check CHECK ((char_length(code) <= 40)),
    CONSTRAINT ops_events_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.ops_events IS 'One row per operational failure the runtime log would lose, counted by the daily check. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';
CREATE UNIQUE INDEX ops_events_box_trigger_claim_idx ON public.ops_events USING btree (site_id, code) WHERE (kind = 'box_trigger'::text);
CREATE UNIQUE INDEX ops_events_claim_idx ON public.ops_events USING btree (kind, site_id, code) WHERE (kind = ANY (ARRAY['hot_topic'::text, 'hot_topic_failed'::text, 'week_recommitted'::text, 'market_footprint'::text, 'week_replanned'::text, 'week_research'::text]));
CREATE INDEX ops_events_kind_at_idx ON public.ops_events USING btree (kind, at);

CREATE TABLE public.page_verdicts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    publication_id uuid NOT NULL,
    site_id uuid NOT NULL,
    week_start date NOT NULL,
    verdict text NOT NULL,
    cause text,
    measured_at timestamp with time zone,
    scan_id uuid,
    measured jsonb,
    movement jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT page_verdicts_cause_check CHECK (((cause IS NULL) OR (cause = ANY (ARRAY['search_untracked'::text, 'unpublished'::text, 'page_not_found'::text, 'question_left_set'::text, 'domain_changed'::text])))),
    CONSTRAINT page_verdicts_cause_iff_not_judgeable CHECK (((verdict = 'not_judgeable'::text) = (cause IS NOT NULL))),
    CONSTRAINT page_verdicts_verdict_check CHECK ((verdict = ANY (ARRAY['working'::text, 'too_early'::text, 'not_working'::text, 'not_judgeable'::text]))),
    CONSTRAINT page_verdicts_pkey PRIMARY KEY (id)
);
CREATE UNIQUE INDEX page_verdicts_one_per_page_per_week ON public.page_verdicts USING btree (publication_id, week_start);
CREATE INDEX page_verdicts_site_week_idx ON public.page_verdicts USING btree (site_id, week_start);

CREATE TABLE public.publication_reads (
    site_id uuid NOT NULL,
    publication_id uuid NOT NULL,
    day date NOT NULL,
    engine text NOT NULL,
    kind text NOT NULL,
    hits integer DEFAULT 1 NOT NULL,
    CONSTRAINT publication_reads_engine_known CHECK ((engine = ANY (ARRAY['chatgpt'::text, 'perplexity'::text, 'claude'::text, 'gemini'::text, 'copilot'::text, 'google'::text, 'bing'::text, 'other'::text, 'none'::text, 'site'::text, 'book'::text, 'quote'::text, 'call'::text, 'link'::text]))),
    CONSTRAINT publication_reads_hits_positive CHECK ((hits > 0)),
    CONSTRAINT publication_reads_kind_known CHECK ((kind = ANY (ARRAY['answer_fetch'::text, 'own_fetch'::text, 'index_fetch'::text, 'referral'::text, 'crawl'::text, 'outbound'::text]))),
    CONSTRAINT publication_reads_outbound_paired CHECK (((kind = 'outbound'::text) = (engine = ANY (ARRAY['site'::text, 'book'::text, 'quote'::text, 'call'::text, 'link'::text])))),
    CONSTRAINT publication_reads_pkey PRIMARY KEY (publication_id, day, engine, kind)
);
COMMENT ON TABLE public.publication_reads IS 'One row per site, page, day, engine and reason: how many times an answer engine fetched a hosted page for someone''s question, how many times a search indexer fetched it, and how many visitors arrived from an AI answer. Counts only — no address, no agent string, no IP, no cookie and no time finer than a day, so nothing here identifies a reader (SPEC §6 and §7, 2026-09-20, issue #921). Written by record_publication_read from the hosted route; read by the AI answers tab''s "AI engines on your blog" card.';
COMMENT ON COLUMN public.publication_reads.day IS 'The UTC day the read happened. The card states the window it draws; a day boundary that followed each site''s own zone would need a second read of the site on a path that must not delay a page.';
COMMENT ON COLUMN public.publication_reads.engine IS 'Which source or link: an AI app, google or bing for a fetch, crawl or visit; other (another site) or none (opened directly) for a visit; site, book, quote, call or link for an outbound click. Training crawlers are never counted.';
COMMENT ON COLUMN public.publication_reads.kind IS 'Why: answer_fetch, own_fetch (a ChatGPT fetch on a day a ReachKit pass asked ChatGPT about the site, never a customer''s count), index_fetch, crawl (a verified Googlebot), referral (a person opening the page, by source) or outbound (a click from the page to the business''s own site, booking, quote or phone link).';
CREATE INDEX idx_publication_reads_site_day ON public.publication_reads USING btree (site_id, day);

CREATE TABLE public.publication_weeks (
    publication_id uuid NOT NULL,
    site_id uuid NOT NULL,
    week_start date NOT NULL,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    reading jsonb,
    CONSTRAINT publication_weeks_counts_object CHECK ((jsonb_typeof(counts) = 'object'::text)),
    CONSTRAINT publication_weeks_monday CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric)),
    CONSTRAINT publication_weeks_pkey PRIMARY KEY (publication_id, week_start)
);
COMMENT ON TABLE public.publication_weeks IS 'One row per hosted page and closed UTC week (from Monday): the week''s counts from publication_reads and the Google reading of the pass that week, kept 57 weeks (SPEC §7, owner ruling 77). Counts only, no visitor identity. A week with no row was not measured.';
CREATE INDEX idx_publication_weeks_site_week ON public.publication_weeks USING btree (site_id, week_start);

CREATE TABLE public.publications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    draft_id uuid NOT NULL,
    site_id uuid NOT NULL,
    destination text NOT NULL,
    live_url text,
    published_at timestamp with time zone,
    verify jsonb,
    unpublished_at timestamp with time zone,
    delivery_state text DEFAULT 'claimed'::text NOT NULL,
    attempt_no integer DEFAULT 0 NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    made_live_by_us boolean DEFAULT false NOT NULL,
    unpublish_outcome text,
    verify_due_at timestamp with time zone,
    acceptance jsonb,
    merged_into uuid,
    announced_at timestamp with time zone,
    search_reading jsonb,
    CONSTRAINT publications_delivery_state_check CHECK ((delivery_state = ANY (ARRAY['claimed'::text, 'delivered'::text, 'failed'::text]))),
    CONSTRAINT publications_merged_into_not_self CHECK (((merged_into IS NULL) OR (merged_into <> id))),
    CONSTRAINT publications_merged_into_only_unpublished CHECK (((merged_into IS NULL) OR (unpublished_at IS NOT NULL))),
    CONSTRAINT publications_unpublish_outcome_check CHECK ((unpublish_outcome = ANY (ARRAY['removed'::text, 'returned_to_draft'::text, 'named_for_removal'::text, 'already_gone'::text, 'unreachable'::text, 'replaced'::text]))),
    CONSTRAINT publications_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.publications.merged_into IS 'Historic, no writer: the publication a merged page''s address answers 301 to. Read by the hosted edge and the page record.';
COMMENT ON COLUMN public.publications.announced_at IS 'When IndexNow last accepted this page''s address (issue 1553). Null: never announced.';
COMMENT ON COLUMN public.publications.search_reading IS 'The page''s newest weekly search reading (issue 1553): Search Console and Bing, seen, cited, crawled.';
CREATE UNIQUE INDEX idx_publications_one_per_draft_destination ON public.publications USING btree (draft_id, destination);
CREATE INDEX idx_publications_site_published ON public.publications USING btree (site_id, published_at);
CREATE INDEX idx_publications_verify_due ON public.publications USING btree (verify_due_at) WHERE (verify IS NULL);

CREATE TABLE public.rate_limits (
    scope text NOT NULL,
    key text NOT NULL,
    window_start timestamp with time zone NOT NULL,
    hits integer DEFAULT 0 NOT NULL,
    CONSTRAINT rate_limits_key_check CHECK ((key ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT rate_limits_pkey PRIMARY KEY (scope, key, window_start)
);
COMMENT ON TABLE public.rate_limits IS 'Abuse-limit counts per scope, hashed key and fixed window, taken only through take_rate_limits. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.refunds (
    invoice_id text NOT NULL,
    user_id uuid NOT NULL,
    subscription_id text,
    domains text[] DEFAULT '{}'::text[] NOT NULL,
    refunded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refunds_pkey PRIMARY KEY (invoice_id)
);
COMMENT ON TABLE public.refunds IS 'First-14-days refunds (owner D4): the refunded invoice, the subscription it ended, its account and the account''s canonical site domains. No FK to users so the once-per-domain rule survives the purge. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
CREATE INDEX refunds_domains_idx ON public.refunds USING gin (domains);
CREATE INDEX refunds_user_id_idx ON public.refunds USING btree (user_id);

CREATE TABLE public.renewal_refunds (
    invoice_id text NOT NULL,
    user_id uuid NOT NULL,
    refunded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT renewal_refunds_pkey PRIMARY KEY (invoice_id)
);
COMMENT ON TABLE public.renewal_refunds IS 'First-renewal refunds (owner D10): the refunded renewal invoice and its account, written once per invoice so a re-delivery neither refunds nor mails twice. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
CREATE INDEX renewal_refunds_user_id_idx ON public.renewal_refunds USING btree (user_id);

CREATE TABLE public.rescore_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mode text DEFAULT 'dry'::text NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    rescored_by text,
    scans_read integer,
    scans_changed integer,
    sites_moved integer,
    scans_written integer,
    scans_left integer,
    summary text,
    error text,
    derivation text,
    auto boolean DEFAULT false NOT NULL,
    held text,
    scans_unreadable integer,
    stale_scans uuid[],
    CONSTRAINT rescore_runs_mode_known CHECK ((mode = ANY (ARRAY['dry'::text, 'apply'::text]))),
    CONSTRAINT rescore_runs_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.rescore_runs IS 'Re-score requests and their answers (issue 1433): inserted by the master session, claimed and answered by the scan/rescore job. dbAdmin()-only; BUILD §10 default-deny; no anon/authenticated policy by design.';
CREATE INDEX idx_rescore_runs_derivation ON public.rescore_runs USING btree (derivation, requested_at DESC);
CREATE INDEX idx_rescore_runs_waiting ON public.rescore_runs USING btree (requested_at) WHERE (started_at IS NULL);

CREATE TABLE public.signin_links (
    user_id uuid NOT NULL,
    sealed text NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    CONSTRAINT signin_links_pkey PRIMARY KEY (user_id)
);
COMMENT ON TABLE public.signin_links IS 'The live sign-in link''s token hash, AES-256-GCM sealed under its own HKDF label, and when it was minted. Re-sent only while younger than 15 minutes; deleted once redeemed. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';

CREATE TABLE public.site_profile_edits (
    site_id uuid NOT NULL,
    removed jsonb DEFAULT '{}'::jsonb NOT NULL,
    added jsonb DEFAULT '{}'::jsonb NOT NULL,
    job text,
    seen jsonb DEFAULT '{}'::jsonb NOT NULL,
    facts_off jsonb DEFAULT '[]'::jsonb NOT NULL,
    edited_at timestamp with time zone DEFAULT now() NOT NULL,
    answers jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT site_profile_edits_added_is_object CHECK ((jsonb_typeof(added) = 'object'::text)),
    CONSTRAINT site_profile_edits_answers_bounded CHECK ((pg_column_size(answers) <= 16384)),
    CONSTRAINT site_profile_edits_answers_is_object CHECK ((jsonb_typeof(answers) = 'object'::text)),
    CONSTRAINT site_profile_edits_facts_off_is_array CHECK ((jsonb_typeof(facts_off) = 'array'::text)),
    CONSTRAINT site_profile_edits_facts_off_max_500 CHECK ((jsonb_array_length(facts_off) <= 500)),
    CONSTRAINT site_profile_edits_job_length CHECK (((job IS NULL) OR (char_length(job) <= 2000))),
    CONSTRAINT site_profile_edits_removed_is_object CHECK ((jsonb_typeof(removed) = 'object'::text)),
    CONSTRAINT site_profile_edits_seen_is_object CHECK ((jsonb_typeof(seen) = 'object'::text)),
    CONSTRAINT site_profile_edits_pkey PRIMARY KEY (site_id)
);
COMMENT ON TABLE public.site_profile_edits IS 'One row per site: the customer''s corrections to the derived site profile — what they removed, what they added, their own wording of what the business does, which derived items they have already been shown, and which grounding passages they switched off. Applied over site_profiles at read time (src/lib/site-profile/business/confirm.ts), so a weekly refresh cannot undo a decision (issue #926, SPEC.md §7 2026-09-20).';
COMMENT ON COLUMN public.site_profile_edits.removed IS 'Field name -> array of the exact derived item texts the customer took out. Matched by text because the crawl writes no id per product or claim.';
COMMENT ON COLUMN public.site_profile_edits.added IS 'Field name -> array of items the customer put in. Theirs, never overwritten by a refresh.';
COMMENT ON COLUMN public.site_profile_edits.job IS 'The customer''s own wording of what the business does, replacing the derived one sentence. Null while they have not reworded it.';
COMMENT ON COLUMN public.site_profile_edits.seen IS 'Field name -> array of derived item texts the customer has already been shown. A derived item absent from it is a new finding and is marked as a suggestion rather than folded into the list, which is what "the refresh may only add new findings as suggestions" means.';
COMMENT ON COLUMN public.site_profile_edits.facts_off IS 'Grounding passages the customer switched off, by exact passage text. The passages themselves are read live from measured page text and are never stored.';

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    plan_status text NOT NULL,
    stripe_customer_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    notify jsonb DEFAULT '{}'::jsonb NOT NULL,
    checkout_session_id text,
    first_signed_in_at timestamp with time zone,
    sign_in_chased_at timestamp with time zone,
    name text,
    pending_email text,
    pending_email_token_hash text,
    pending_email_sent_at timestamp with time zone,
    stripe_subscription_id text,
    paid_through timestamp with time zone DEFAULT now() NOT NULL,
    cancelled_at timestamp with time zone,
    last_subscription_event_id text,
    purge_due_at timestamp with time zone,
    cancellation_mailed_at timestamp with time zone,
    winback_sent_at timestamp with time zone,
    CONSTRAINT users_notify_is_object CHECK ((jsonb_typeof(notify) = 'object'::text)),
    CONSTRAINT users_plan_status_check CHECK ((plan_status = ANY (ARRAY['active'::text, 'past_due'::text, 'canceled'::text]))),
    CONSTRAINT users_checkout_session_id_key UNIQUE (checkout_session_id),
    CONSTRAINT users_email_key UNIQUE (email),
    CONSTRAINT users_pkey PRIMARY KEY (id),
    CONSTRAINT users_stripe_customer_id_key UNIQUE (stripe_customer_id)
);
COMMENT ON COLUMN public.users.id IS 'The account''s auth.users.id (#468): Supabase Auth owns the sign-in link and the session; this row owns everything else.';
COMMENT ON COLUMN public.users.plan_status IS 'The record of what Stripe says; read by no gate (ADR-050). Access is users.paid_through > now() alone — a cancelled or past_due subscription with a future paid_through HAS access, and an active one with a past paid_through has none.';
COMMENT ON COLUMN public.users.deleted_at IS 'The tombstone (ADR-051). Deletion stamps it and issues no DELETE: unreachability is enforced by the row policies'' deleted_at is null condition, never by callers, and the rows themselves go at 30 days through the purge — the only deleter in this schema. Never add a cascade to any foreign key referencing this table, and never "finish" the delete path here.';
COMMENT ON COLUMN public.users.checkout_session_id IS 'The completed Checkout Session this account was opened from — provisioning''s replay key (REQ-024 c3).';
COMMENT ON COLUMN public.users.first_signed_in_at IS 'When this account was first signed in to. Null means nobody has: what the 15-minute chase reads (REQ-024 c5).';
COMMENT ON COLUMN public.users.sign_in_chased_at IS 'When the 15-minute chase mail was sent. Null means it has not been: a tick that runs twice sends once (REQ-024 c5).';
COMMENT ON COLUMN public.users.name IS 'The account holder''s own name, as the account card shows it (BUILD §4.7). Null until they write one; nothing fabricates it.';
COMMENT ON COLUMN public.users.pending_email IS 'An address awaiting confirmation. Null means no change is pending. Never the address that signs in — that is users.email until the link is redeemed (REQ-077 c2).';
COMMENT ON COLUMN public.users.pending_email_token_hash IS 'The SHA-256 of the email_change token this pending change is waiting on, so cancelling can spend it. Never a plaintext token (BP-061 d3).';
COMMENT ON COLUMN public.users.pending_email_sent_at IS 'When the pending change''s link was sent. The change lapses EMAIL_CHANGE_TTL_H after it (REQ-077 c4).';
COMMENT ON COLUMN public.users.stripe_subscription_id IS 'The subscription paid_through is advanced from. Null before the first subscription event arrives (REQ-076 c8).';
COMMENT ON COLUMN public.users.paid_through IS 'THE access gate: access is this date being in the future, and nothing else (ADR-050). Stamped by onSubscriptionEvent, never computed at read time.';
COMMENT ON COLUMN public.users.cancelled_at IS 'When the customer cancelled. A record, never a gate: a cancelled account keeps access until paid_through passes (REQ-076 c3, c8).';
COMMENT ON COLUMN public.users.last_subscription_event_id IS 'The last vendor event applied to this row. A second delivery of that same event id changes nothing — the durable half of onSubscriptionEvent''s idempotence.';
COMMENT ON COLUMN public.users.purge_due_at IS 'When this account''s rows are removed for good — stamped at deletion as deleted_at + 30 days (ERASURE_DAYS) and never recomputed, so changing the pin cannot move a date already promised (REQ-079 c7).';
CREATE INDEX users_awaiting_sign_in_idx ON public.users USING btree (checkout_session_id) WHERE ((first_signed_in_at IS NULL) AND (sign_in_chased_at IS NULL));
CREATE UNIQUE INDEX users_email_lower_key ON public.users USING btree (lower(email));
CREATE INDEX users_paid_through_idx ON public.users USING btree (paid_through);
CREATE UNIQUE INDEX users_pending_email_lower_key ON public.users USING btree (lower(pending_email)) WHERE (pending_email IS NOT NULL);
CREATE INDEX users_purge_due_idx ON public.users USING btree (purge_due_at) WHERE (purge_due_at IS NOT NULL);

CREATE TABLE public.vendor_days (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor text NOT NULL,
    day date NOT NULL,
    kind text NOT NULL,
    billed_cents numeric(12,4),
    currency text DEFAULT 'usd'::text NOT NULL,
    balance_cents numeric(12,4),
    deposited_cents numeric(12,4),
    source text NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vendor_days_currency_known CHECK ((currency = ANY (ARRAY['usd'::text, 'eur'::text]))),
    CONSTRAINT vendor_days_kind_known CHECK ((kind = ANY (ARRAY['usage'::text, 'fixed'::text, 'box'::text]))),
    CONSTRAINT vendor_days_one_row UNIQUE (vendor, day, kind),
    CONSTRAINT vendor_days_pkey PRIMARY KEY (id)
);
COMMENT ON TABLE public.vendor_days IS 'What each vendor billed: usage per UTC day (DataForSEO from its balance, Anthropic from its cost report) and one fixed row per vendor per month. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';

SET check_function_bodies = DEFAULT;

ALTER TABLE public.destinations ADD CONSTRAINT destinations_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.draft_days ADD CONSTRAINT draft_days_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.drafts ADD CONSTRAINT drafts_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES public.opportunities(id);
ALTER TABLE public.drafts ADD CONSTRAINT drafts_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.fact_changes ADD CONSTRAINT fact_changes_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.fact_changes ADD CONSTRAINT fact_changes_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.fetch_facts ADD CONSTRAINT fetch_facts_fetch_id_fkey FOREIGN KEY (fetch_id) REFERENCES public.fetches(id);
ALTER TABLE public.fetch_text ADD CONSTRAINT fetch_text_fetch_id_fkey FOREIGN KEY (fetch_id) REFERENCES public.fetches(id);
ALTER TABLE public.fetches ADD CONSTRAINT fetches_draft_id_fkey FOREIGN KEY (draft_id) REFERENCES public.drafts(id);
ALTER TABLE public.fetches ADD CONSTRAINT fetches_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.fetches ADD CONSTRAINT fetches_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.known_content ADD CONSTRAINT known_content_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.leads ADD CONSTRAINT leads_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.market_changes ADD CONSTRAINT market_changes_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.market_changes ADD CONSTRAINT market_changes_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.opportunities ADD CONSTRAINT opportunities_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.opportunities ADD CONSTRAINT opportunities_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.page_verdicts ADD CONSTRAINT page_verdicts_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.publications(id);
ALTER TABLE public.page_verdicts ADD CONSTRAINT page_verdicts_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES public.scans(id);
ALTER TABLE public.page_verdicts ADD CONSTRAINT page_verdicts_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.publication_reads ADD CONSTRAINT publication_reads_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.publications(id);
ALTER TABLE public.publication_reads ADD CONSTRAINT publication_reads_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.publication_weeks ADD CONSTRAINT publication_weeks_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.publications(id);
ALTER TABLE public.publication_weeks ADD CONSTRAINT publication_weeks_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.publications ADD CONSTRAINT publications_draft_id_fkey FOREIGN KEY (draft_id) REFERENCES public.drafts(id);
ALTER TABLE public.publications ADD CONSTRAINT publications_merged_into_fkey FOREIGN KEY (merged_into) REFERENCES public.publications(id);
ALTER TABLE public.publications ADD CONSTRAINT publications_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.scans ADD CONSTRAINT scans_remeasure_of_fkey FOREIGN KEY (remeasure_of) REFERENCES public.scans(id);
ALTER TABLE public.scans ADD CONSTRAINT scans_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.scans ADD CONSTRAINT scans_supersedes_scan_id_fkey FOREIGN KEY (supersedes_scan_id) REFERENCES public.scans(id);
ALTER TABLE public.signin_links ADD CONSTRAINT signin_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
ALTER TABLE public.site_profile_edits ADD CONSTRAINT site_profile_edits_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE public.sites ADD CONSTRAINT sites_provisioned_from_scan_id_fkey FOREIGN KEY (provisioned_from_scan_id) REFERENCES public.scans(id);
ALTER TABLE public.sites ADD CONSTRAINT sites_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

-- A bare Postgres, as the tests use, has no auth.users.
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    ALTER TABLE public.users ADD CONSTRAINT users_id_auth_users_fkey FOREIGN KEY (id) REFERENCES auth.users(id) NOT VALID;
  END IF;
END
$$;

CREATE TRIGGER drafts_cost_from_ledger BEFORE UPDATE OF cost_cents, carried_cents ON public.drafts FOR EACH ROW EXECUTE FUNCTION public.drafts_cost_from_ledger();
CREATE TRIGGER drafts_passage_immutable BEFORE UPDATE ON public.drafts FOR EACH ROW EXECUTE FUNCTION public.drafts_passage_is_immutable();
CREATE TRIGGER fetches_attribute BEFORE INSERT ON public.fetches FOR EACH ROW EXECUTE FUNCTION public.fetches_attribute();
CREATE TRIGGER fetches_roll_up AFTER INSERT OR UPDATE OF cost_cents, activity, draft_id ON public.fetches FOR EACH ROW EXECUTE FUNCTION public.fetches_roll_up();
CREATE TRIGGER opportunities_acceptance_immutable BEFORE UPDATE ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.opportunities_acceptance_is_immutable();
CREATE TRIGGER opportunities_status_changed_at BEFORE UPDATE ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.opportunities_touch_status_changed_at();
CREATE TRIGGER publications_acceptance_immutable BEFORE UPDATE ON public.publications FOR EACH ROW EXECUTE FUNCTION public.publications_acceptance_is_immutable();
CREATE TRIGGER scans_cost_from_ledger BEFORE UPDATE OF cost_cents, carried_cents ON public.scans FOR EACH ROW EXECUTE FUNCTION public.scans_cost_from_ledger();
CREATE TRIGGER scans_tile_reads BEFORE INSERT OR UPDATE OF report ON public.scans FOR EACH ROW WHEN ((new.tier = 'weekly'::text)) EXECUTE FUNCTION public.scans_tile_reads();

-- No policy, by design: only service_role reads or writes a row.
ALTER TABLE public.churned_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domain_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draft_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fact_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fetch_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fetch_text ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fetches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_error_mails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.known_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_spots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_verdicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publication_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publication_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.renewal_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescore_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signin_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_profile_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_days ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE, UPDATE ON TABLE
    public.known_content, public.scans, public.churned_contacts, public.fetches, public.sites,
    public.destinations, public.domain_blocks, public.draft_days, public.drafts, public.email_suppressions,
    public.fact_changes, public.fetch_facts, public.fetch_text, public.site_profiles, public.job_days,
    public.job_runs, public.leads, public.market_changes, public.opportunities, public.publication_reads,
    public.publication_weeks, public.publications, public.rate_limits, public.rescore_runs, public.signin_links,
    public.site_profile_edits, public.users, public.vendor_days
TO service_role;
GRANT SELECT ON TABLE
    public.cost_site_day, public.free_scan_listing
TO service_role;
GRANT SELECT, INSERT, DELETE ON TABLE
    public.job_error_mails, public.ops_events
TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE
    public.offer_spots
TO service_role;
GRANT SELECT, INSERT ON TABLE
    public.page_verdicts
TO service_role;
GRANT UPDATE (at, read) ON TABLE public.ops_events TO service_role;
