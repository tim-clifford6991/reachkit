-- supabase/migrations/20261209120100_scans_tile_reads_backfill.sql
--
-- Fills scans.tile_reads for the weekly passes stored before `20261209120000_scans_tile_reads.sql`, at 0¢:
-- SQL over stored rows, no vendor or model call. Applied after that file, by hand, outside Sun 20:00 – Mon 09:00
-- and 07:30 – 08:30 UTC.
--
-- Run it again and again until it reports `UPDATE 0`. Each run is one batch of 50 rows: at the largest stored
-- report (1,442 KB compressed) and docs/RUNBOOK.md §9's 5 MB/s that is about 72 MB, about 14 s. A batch that passes
-- the timeout rolls back whole and changes nothing. It sets tile_reads only, so the report keeps its stored value
-- and the trigger (which fires on `update of report`) does not run.

-- Local to this batch's transaction, so the timeout never outlives the file.
begin;
set local statement_timeout = '15s';

update public.scans
   set tile_reads = public.tile_reads_of(report)
 where id in (
   select id
     from public.scans
    where tier = 'weekly'
      and report is not null
      and tile_reads is null
    limit 50
 );

commit;
