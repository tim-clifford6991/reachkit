-- supabase/migrations/20261220224800_jobs_ops_events_claim_unique.sql
--
-- A once-only claim is held by one run: a second `(kind, site_id, code)` row of a claim kind is
-- unrepresentable, so `claimOpsEvent`'s insert answers "already held" on the duplicate key.
-- The kind list must equal `CLAIM_KINDS` in `src/lib/ops/events.ts`.
--
-- Applied right AFTER the deploy that ships the in-place `replaceOpsEvent`: the old replace inserts a
-- second row before deleting the first, which this index refuses.

create unique index ops_events_claim_idx on ops_events (kind, site_id, code)
  where kind in ('hot_topic', 'hot_topic_failed', 'week_recommitted', 'market_footprint', 'week_replanned', 'week_research');
