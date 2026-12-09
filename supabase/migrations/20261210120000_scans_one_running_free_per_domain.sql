-- supabase/migrations/20261210120000_scans_one_running_free_per_domain.sql
--
-- Expand-only: one partial unique index, built without blocking reads or
-- writes, so two networks claiming one domain cannot both run a free scan.
-- `network_hash is not null` keeps part retries, which carry no network, outside it.
--
-- One statement in its own file: `concurrently` fails inside a transaction,
-- and a paste of two statements is one. A failed build leaves an invalid
-- index: drop it and run this again (docs/RUNBOOK.md §9).
create unique index concurrently if not exists idx_scans_one_running_free_per_domain on public.scans (domain)
  where status = 'running' and tier = 'free' and network_hash is not null;
