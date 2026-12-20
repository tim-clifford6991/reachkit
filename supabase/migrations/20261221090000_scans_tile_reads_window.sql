-- supabase/migrations/20261221090000_scans_tile_reads_window.sql
--
-- Widens scans.tile_reads to every report key Overview's window of weeks reads, so that read takes one small stored
-- value instead of decompressing each weekly report once per path (it timed out at 14 paths × 12 weeks).
--
-- Expand-only, and the file re-runs cleanly. Only the function changes: the column, the trigger, the grants and the
-- generated types stay as they are. New writes carry the wider keys at once; `..._window_backfill.sql` refills the
-- passes already stored, and runs to `UPDATE 0` before the deploy whose code reads the new keys.

-- Only the keys the report has, so tile_reads->k is exactly report->k: a missing key stays missing, never JSON null.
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
      where e.key in ('questions', 'serps', 'pageQuestions', 'ownRankedRows', 'ownRanked', 'prompts', 'aiAnswers',
                      'version', 'domain', 'verdict', 'robots', 'presence', 'rivalSizes', 'siteIssues',
                      'measuredCategory', 'locale')),
    '{}'::jsonb)
  end;
$$;

revoke all on function tile_reads_of(jsonb) from public;
revoke all on function tile_reads_of(jsonb) from anon;
revoke all on function tile_reads_of(jsonb) from authenticated;
grant execute on function tile_reads_of(jsonb) to service_role;

comment on column scans.tile_reads is
  'The weekly report''s keys the Overview tiles, the Monday mail and the window of weeks read, as stored in report, '
  'written by the scans_tile_reads trigger through tile_reads_of. Null on free scans and until backfilled.';
