-- One row per website entered for a free first page, and the page itself on one of them.
-- Safe before and after the code that writes it: nothing existing reads or writes these, and every stored row passes the wider check
-- and the new index.
begin;
set local lock_timeout = '3s';

alter table public.scans
  drop constraint scans_tier_check,
  add constraint scans_tier_check check (tier in ('free', 'deep', 'weekly', 'first_page')),
  add column came_from text,
  add column first_page jsonb;

comment on column public.scans.came_from is 'The page of ours the visitor came from: a path, never a full address.';
comment on column public.scans.first_page is 'How far the free first page is, and the page (src/lib/free-page/store.ts).';

-- One page per website. A page written from one visitor's own words is theirs alone, so it takes no website's place.
create unique index idx_scans_one_first_page_per_domain on public.scans (domain)
  where tier = 'first_page' and free_page_state is not null and first_page ->> 'sentence' is null;

-- One lead per address and scan: two presses at the same moment are one person.
-- Refused, and all of this undone, where a pair exists: select scan_id, lower(email), count(*) from leads group by 1, 2 having count(*) > 1;
create unique index idx_leads_one_per_scan_and_address on public.leads (scan_id, lower(email));

-- Its spend is free-scan spend.
create or replace function public.scan_activity(p_scan_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when s.tier in ('free', 'first_page') and s.smoke then 'smoke'
    when s.tier in ('free', 'first_page') and public.is_test_domain(s.domain) then 'test'
    when s.tier in ('free', 'first_page') then 'free_scan'
    when s.tier = 'weekly' then 'weekly'
    when exists (
      select 1 from public.scans e
       where e.site_id = s.site_id and e.tier = 'deep' and e.id <> s.id and e.created_at < s.created_at
    ) then 'rescore'
    else 'onboarding'
  end
  from public.scans s
  where s.id = p_scan_id;
$$;

commit;
