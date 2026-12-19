-- supabase/migrations/20261219010000_sites_content_fact_changes_kinds.sql
--
-- SPEC §7 *A fact the business changed* (owner, 2026-12-18, 2026-12-19): a set may be a product, fact or answer by its own
-- words (`offering`) or a claim about a competitor our page may not make (`rival`), beside a price and a count.
-- Expand-only: every stored row passes the wider check, and the file re-runs cleanly.

alter table fact_changes drop constraint if exists fact_changes_kind;
alter table fact_changes add constraint fact_changes_kind check (kind in ('price', 'count', 'offering', 'rival'));
