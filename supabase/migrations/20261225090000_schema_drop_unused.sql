-- Removes policies, columns and indexes nothing uses. The data in the columns is not kept.
-- Apply AFTER the deploy that stops writing `sites.publishing_changed_*` and `site_profiles.logo_source`.
begin;
set local lock_timeout = '3s';

-- The app reaches every table through `service_role`, which keeps every privilege it had.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
drop policy destinations_select_own on public.destinations;
drop policy drafts_select_own on public.drafts;
drop policy fact_changes_select_own on public.fact_changes;
drop policy known_content_select_own on public.known_content;
drop policy leads_select_own on public.leads;
drop policy market_changes_select_own on public.market_changes;
drop policy opportunities_select_own on public.opportunities;
drop policy page_verdicts_select_own on public.page_verdicts;
drop policy publication_reads_select_own on public.publication_reads;
drop policy publication_weeks_select_own on public.publication_weeks;
drop policy publications_select_own on public.publications;
drop policy scans_select_own on public.scans;
drop policy site_profile_edits_select_own on public.site_profile_edits;
drop policy site_profiles_select_own on public.site_profiles;
drop policy sites_select_own on public.sites;
drop policy users_select_own on public.users;

alter table public.leads drop column consented_at;
alter table public.known_content drop column excerpt;
alter table public.sites
  drop column publishing_changed_at,
  drop column publishing_changed_by;
alter table public.site_profiles drop column logo_source;

-- Each index named on the right starts with the same columns.
drop index public.idx_sites_user_id; -- sites_one_per_user
drop index public.idx_publications_draft_id; -- idx_publications_one_per_draft_destination
drop index public.idx_publications_site_id; -- idx_publications_site_published
drop index public.idx_opportunities_site_id; -- opportunities_site_status_idx
drop index public.opportunities_site_open_idx; -- opportunities_site_status_idx
drop index public.idx_drafts_site_id; -- idx_drafts_site_state
drop index public.known_content_site; -- known_content_identity
drop index public.page_verdicts_publication_idx; -- page_verdicts_one_per_page_per_week
-- No query filters on it.
drop index public.idx_drafts_claim_outstanding;

commit;
