-- scans.market_because: why the report's market was withdrawn, stored once per
-- row, so the gallery's withdrawn-market filter never unpacks a report.
--
-- PostgREST's parameterised query cannot prove the partial index's
-- `is_current` predicate, so that index is never used; a stored column is.
-- A stored generated column cannot drift from `report`, and the table rewrite
-- that adds it fills every stored scan at 0¢. Expand-only: no writer names it.

-- A queued ACCESS EXCLUSIVE lock stalls every read of scans; give up instead.
set lock_timeout = '3s';
alter table scans add column if not exists market_because text generated always as (report #>> '{market,because}') stored;
reset lock_timeout;
