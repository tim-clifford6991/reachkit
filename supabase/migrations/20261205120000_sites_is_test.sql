-- supabase/migrations/20261205120000_sites_is_test.sql
--
-- A test site is a stored fact: the owner's box trigger names it by domain, and its re-runs and test writes share one day.
-- Expand-only: one new column with a default, and the file re-runs cleanly. Only the service role writes `sites`
-- (`sites_update_own` was dropped in `20261120120000_rls_sessions_read_only.sql`), so no customer can mark one.

alter table sites add column if not exists is_test boolean not null default false;

update sites set is_test = true where domain = 'reachkit.app' and not is_test;
