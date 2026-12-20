-- supabase/migrations/20261220220100_scans_tile_reads_window_backfill.sql
--
-- Refills scans.tile_reads with the window's keys for the weekly passes stored before
-- `20261220220000_scans_tile_reads_window.sql`, at 0¢: SQL over stored rows, no vendor or model call. Applied after
-- that file, by hand, outside Sun 20:00 – Mon 09:00 and 07:30 – 08:30 UTC.
--
-- Run it again and again until it reports `UPDATE 0`, before the deploy whose readWindow reads tile_reads. Each run
-- is one batch of 50 rows, sized as `20261209120100_scans_tile_reads_backfill.sql`; a batch that passes the timeout
-- rolls back whole and changes nothing. It sets tile_reads only, so the trigger (on `update of report`) does not run.
--
-- A row is picked while its tile_reads has none of the window's keys and its report has one; the small tile_reads is
-- tested first, so a done row's report is never decompressed. A refilled row holds every key its report has, so it is
-- never picked again, and a report with none of those keys is never picked: the loop ends.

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
      and not coalesce(tile_reads ?| array['version', 'domain', 'verdict', 'robots', 'presence', 'rivalSizes',
                                           'siteIssues', 'measuredCategory', 'locale'], false)
      and report ?| array['version', 'domain', 'verdict', 'robots', 'presence', 'rivalSizes', 'siteIssues',
                          'measuredCategory', 'locale']
    limit 50
 );

commit;
