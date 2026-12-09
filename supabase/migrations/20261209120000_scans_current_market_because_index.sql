-- supabase/migrations/20261209120000_scans_current_market_because_index.sql
--
-- Expand-only: one partial index, built without blocking reads or writes, so
-- the gallery's withdrawn-market filter is answered without reading reports.
--
-- One statement in its own file: `concurrently` fails inside a transaction,
-- and a paste of two statements is one. A failed build leaves an invalid
-- index: drop it and run this again (docs/RUNBOOK.md §9).
create index concurrently if not exists idx_scans_current_market_because on public.scans (((report -> 'market') ->> 'because')) include (domain)
  where is_current;
