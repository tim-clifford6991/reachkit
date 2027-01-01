-- Removes two tables, three columns, two functions, three indexes and `pg_trgm`, which no code reads or writes.
-- Apply AFTER the deploy that stops naming them. It raises, and changes nothing, if a scan holds a correction.
begin;
set local lock_timeout = '3s';

-- Held to the end, so nothing is written between the check and the drop.
lock table public.sites, public.scans, public.known_content, public.rescore_runs, public.ops_events
  in access exclusive mode;

do $$
begin
  if exists (select 1 from public.scans where correction_state <> 'none' or supersedes_scan_id is not null) then
    raise exception 'A scan holds a correction, so nothing was dropped';
  end if;
end;
$$;

drop function public.known_content_near(uuid, text, integer);
drop table public.known_content;
drop extension pg_trgm;

drop function public.rescore_reports(timestamptz, uuid, integer);
drop table public.rescore_runs;

-- No scan that runs carries a network hash any more, so neither index can hold a row.
drop index public.idx_scans_one_running_free_per_domain;
drop index public.idx_scans_one_running_per_network;

-- The two correction arguments stay and are ignored: the code that is live names them in its call.
create or replace function public.store_current_report(
  p_scan_id uuid, p_domain text, p_site_id uuid, p_tier text, p_status text, p_score integer, p_drivers jsonb,
  p_report jsonb, p_cost_cents numeric, p_stopped_reason text, p_correction_state text, p_supersedes_scan_id uuid,
  p_make_current boolean
) returns uuid
language plpgsql
set search_path to ''
as $$
begin
  -- The row: a pass adopts the one already inserted under its id, or inserts it.
  update public.scans set
    site_id        = coalesce(p_site_id, site_id),
    domain         = p_domain,
    tier           = p_tier,
    status         = p_status,
    score          = p_score,
    drivers        = p_drivers,
    report         = p_report,
    cost_cents     = p_cost_cents,
    finished_at    = now(),
    stopped_reason = p_stopped_reason
  where id = p_scan_id;

  if not found then
    insert into public.scans (
      id, site_id, domain, tier, status, score, drivers, report, cost_cents, finished_at, stopped_reason
    ) values (
      p_scan_id, p_site_id, p_domain, p_tier, p_status, p_score, p_drivers, p_report, p_cost_cents, now(), p_stopped_reason
    );
  end if;

  -- The flip, in the one order the partial unique index permits: the domain's previous pointer is cleared first.
  if p_make_current then
    update public.scans set is_current = false
      where domain = p_domain and is_current and id <> p_scan_id;
    update public.scans set is_current = true where id = p_scan_id;
  end if;

  return p_scan_id;
end;
$$;
alter table public.scans
  drop column supersedes_scan_id,
  drop column correction_state,
  drop column from_incomplete_rescan;

-- A page that left review between the save's read and this write keeps the deadline it has.
create or replace function public.save_publishing_settings(
  p_site_id uuid, p_veto_hours integer, p_publish_time time without time zone, p_timezone text, p_drafts jsonb
) returns integer
language plpgsql
set search_path to ''
as $$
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
  where drafts.id = rows.draft_id and drafts.site_id = p_site_id and drafts.state = 'in_review';

  get diagnostics touched = row_count;
  return touched;
end;
$$;

-- The claims still made; old rows of the kinds left out stay.
drop index public.ops_events_claim_idx;
create unique index ops_events_claim_idx on public.ops_events using btree (kind, site_id, code)
  where kind in ('hot_topic', 'hot_topic_failed', 'week_research');

commit;
