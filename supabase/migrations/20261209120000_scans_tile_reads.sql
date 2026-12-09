-- supabase/migrations/20261209120000_scans_tile_reads.sql
--
-- scans.tile_reads: the seven report keys the Overview tiles and the Monday mail count over, stored beside the
-- report so a tab reads a few KB instead of decompressing every weekly report once per path.
--
-- Expand-only, and the file re-runs cleanly. The column is nullable, so adding it rewrites nothing. A trigger
-- fills it on every weekly report write, the RPC, the late-answers update and the rescore box alike, so no
-- writer can drift from it. `..._scans_tile_reads_backfill.sql` fills the passes already stored. No app code
-- reads it yet; the report stays the source.

-- A queued ACCESS EXCLUSIVE lock stalls every read of scans; give up instead.
set lock_timeout = '3s';

alter table scans add column if not exists tile_reads jsonb;

comment on column scans.tile_reads is
  'The weekly report''s questions, serps, pageQuestions, ownRankedRows, ownRanked, prompts and aiAnswers keys, '
  'as stored in report, written by the scans_tile_reads trigger. Null on free scans and until backfilled.';

-- Only the keys the report has, so tile_reads->k is exactly report->k: a missing key stays missing, never JSON null.
-- A non-null report always yields an object, so the backfill's `tile_reads is null` loop ends.
create or replace function tile_reads_of(report jsonb)
returns jsonb
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when report is not null then coalesce(
    (select jsonb_object_agg(e.key, e.value)
       from jsonb_each(case when jsonb_typeof(report) = 'object' then report end) e
      where e.key in ('questions', 'serps', 'pageQuestions', 'ownRankedRows', 'ownRanked', 'prompts', 'aiAnswers')),
    '{}'::jsonb)
  end;
$$;

revoke all on function tile_reads_of(jsonb) from public;
revoke all on function tile_reads_of(jsonb) from anon;
revoke all on function tile_reads_of(jsonb) from authenticated;
grant execute on function tile_reads_of(jsonb) to service_role;

create or replace function scans_tile_reads()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.tile_reads := public.tile_reads_of(new.report);
  return new;
end;
$$;

create or replace trigger scans_tile_reads
  before insert or update of report on public.scans
  for each row
  when (new.tier = 'weekly')
  execute function public.scans_tile_reads();
