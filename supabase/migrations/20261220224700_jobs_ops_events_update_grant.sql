-- supabase/migrations/20261220224700_jobs_ops_events_update_grant.sql
--
-- `replaceOpsEvent` rewrites a held claim's `read` and `at` in place, so a claim key never holds two rows.
-- A column grant to service_role only; anon and authenticated keep no grant.
--
-- Expand-only: old code never updates. Applied before the deploy that ships the in-place replace.

grant update (read, at) on ops_events to service_role;
