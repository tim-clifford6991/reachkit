-- Deletes the rows of two event kinds no code reads or writes. Apply after 20270101150000, which took both out of
-- `ops_events_claim_idx`, and before or after the deploy of this file: no release since that one names either kind.
begin;
set local lock_timeout = '3s';

delete from public.ops_events where kind in ('week_replanned', 'market_footprint');

commit;
