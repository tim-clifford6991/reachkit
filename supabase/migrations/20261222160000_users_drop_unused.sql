-- Drops the stamps of retired mails, which no code reads or writes, and the heartbeat row of the deleted `scan/run` job.
-- Apply after the deploy whose types stop naming them. `scans.listing_category` stays: `free_scan_listing` reads it.
set lock_timeout = '3s';

alter table users
  drop column if exists payment_failed_mailed_at,
  drop column if exists inactivity_nudged_at;

alter table drafts drop column if exists opened_at;

delete from job_runs where job_id = 'scan/run';

reset lock_timeout;
