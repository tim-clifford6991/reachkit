-- supabase/migrations/20261204120000_sites_content_fact_changes.sql
--
-- SPEC §7 *Refreshes of our own pages* (owner rulings 1, 3 and 4, 2026-12-04): a fact the business changed on its own
-- site, found by its weekly pass and corrected in place on every live page that states it.
-- Expand-only: one new table, and the file re-runs cleanly.
--
-- One row per site and changed fact, inserted before any page is corrected, so a second run of the same pass finds the
-- row and starts no second set. `pages` holds, per page that states the old figure, the version that corrects it or
-- why it was left (edited by the customer, a refresh they stopped, a window still to open, a place no swap could fix).

create table if not exists fact_changes (
  site_id uuid not null references sites (id),
  set_key text not null,
  kind text not null,
  unit text not null,
  old jsonb not null,
  was text not null,
  now text not null,
  source_url text not null,
  read_at timestamptz not null,
  scan_id uuid not null references scans (id),
  applied_at timestamptz,
  pages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (site_id, set_key),
  constraint fact_changes_kind check (kind in ('price', 'count')),
  constraint fact_changes_pages_array check (jsonb_typeof(pages) = 'array')
);

alter table fact_changes enable row level security;

comment on table fact_changes is
  'One row per site and changed fact: the figures its live pages stated, the sentence now true, and each page''s '
  'correction or why it was left (SPEC §7, owner rulings 2026-12-04).';

-- The customer's own sets, and only their own.
drop policy if exists fact_changes_select_own on fact_changes;
create policy fact_changes_select_own on fact_changes for select to authenticated
  using (
    exists (
      select 1
        from sites s
        join users u on u.id = s.user_id
       where s.id = fact_changes.site_id
         and s.user_id = (select auth.uid())
         and u.deleted_at is null
    )
  );

grant select on fact_changes to authenticated;
grant select, insert, update, delete on fact_changes to service_role;
