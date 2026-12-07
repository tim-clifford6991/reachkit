-- supabase/migrations/20261206120000_publications_reads_own_fetch_ledger.sql
--
-- SPEC §7 *Hosted reads are counts*: a fetch that may be ReachKit's own asking is left out. A pass asks only ChatGPT
-- and Google AI Mode, and no Google agent is an answer_fetch, so only a ChatGPT fetch on a day the ledger holds a
-- ChatGPT ask for the site can be ours. A scans row alone (any engine, a cache hit) no longer makes one ours.
-- Expand-only: the writer keeps its signature and grants, and the data fix below re-runs as a no-op.
-- Undo: re-apply 20261122180000's function and refile every pass-day answer_fetch as own_fetch.

create or replace function record_publication_read(
  p_site_id uuid,
  p_publication_id uuid,
  p_day date,
  p_engine text,
  p_kind text,
  p_keep_days integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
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
revoke all on function record_publication_read(uuid, uuid, date, text, text, integer) from public;
revoke all on function record_publication_read(uuid, uuid, date, text, text, integer) from anon;
revoke all on function record_publication_read(uuid, uuid, date, text, text, integer) from authenticated;
grant execute on function record_publication_read(uuid, uuid, date, text, text, integer) to service_role;

-- Every own_fetch the rule above would not file as ours goes back to its answer_fetch cell.
with refiled as (
  delete from public.publication_reads r
   where r.kind = 'own_fetch'
     and not (
       r.engine = 'chatgpt' and exists (
         select 1
           from public.fetches f
          where f.site_id = r.site_id
            and f.source = 'ai_optimization/chat_gpt/llm_scraper'
            and f.created_at >= r.day::timestamp at time zone 'UTC'
            and f.created_at < (r.day + 1)::timestamp at time zone 'UTC'
       )
     )
  returning r.site_id, r.publication_id, r.day, r.engine, r.hits
)
insert into public.publication_reads (site_id, publication_id, day, engine, kind, hits)
select site_id, publication_id, day, engine, 'answer_fetch', hits
  from refiled
on conflict (publication_id, day, engine, kind)
do update set hits = public.publication_reads.hits + excluded.hits;

-- The weeks since own_fetch began are still wholly in the 28 daily days, so their fetch keys are refolded from them.
update public.publication_weeks w
   set counts = (w.counts - array(
                   select k from jsonb_object_keys(w.counts) k where k like 'own_fetch:%' or k like 'answer_fetch:%'
                 ))
                || coalesce((
                   select jsonb_object_agg(d.kind || ':' || d.engine, d.hits)
                     from (
                       select r.kind, r.engine, sum(r.hits)::integer as hits
                         from public.publication_reads r
                        where r.publication_id = w.publication_id
                          and r.day >= w.week_start
                          and r.day < w.week_start + 7
                          and r.kind in ('own_fetch', 'answer_fetch')
                        group by r.kind, r.engine
                     ) d
                 ), '{}'::jsonb)
 where w.week_start >= date '2026-11-16';

comment on column publication_reads.kind is
  'Why: answer_fetch, own_fetch (a ChatGPT fetch on a day a ReachKit pass asked ChatGPT about the site, never a '
  'customer''s count), index_fetch, crawl (a verified Googlebot), referral (a person opening the page, by source) or '
  'outbound (a click from the page to the business''s own site, booking, quote or phone link).';
