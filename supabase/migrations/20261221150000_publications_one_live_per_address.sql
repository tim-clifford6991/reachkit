-- supabase/migrations/20261221150000_publications_one_live_per_address.sql
--
-- One live version per address. A new version going live stamps the versions it replaces with
-- `unpublished_at` and the outcome `replaced` (`src/lib/publish/attempt/index.ts`); no row is deleted.
-- This widens the outcome check to allow it, then stamps the older versions already live beside a newer one,
-- each at the moment the version after it went live, so a page's history stands one version at a time.
-- An address is the site, the destination and the slug (the last path segment), as the hosted edge serves it.
-- A metadata fix is not a version of its page's content and is left as it is.
--
-- Applied BEFORE the deploy that ships the replacing publish: the old check refuses `replaced`.

alter table publications drop constraint publications_unpublish_outcome_check;
alter table publications add constraint publications_unpublish_outcome_check
  check (unpublish_outcome in (
    'removed', 'returned_to_draft', 'named_for_removal', 'already_gone', 'unreachable', 'replaced'
  ));

with live as (
  select p.id, p.site_id, p.destination, p.published_at,
    substring(
      rtrim(regexp_replace(split_part(split_part(p.live_url, '#', 1), '?', 1), '^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*', ''), '/')
      from '[^/]+$'
    ) as slug
  from publications p
  join drafts d on d.id = p.draft_id
  left join opportunities o on o.id = d.opportunity_id
  where p.published_at is not null
    and p.unpublished_at is null
    and p.live_url is not null
    and o.type is distinct from 'fix_page'
),
replaced as (
  select id, lead(published_at) over (partition by site_id, destination, slug order by published_at, id) as by_then
  from live
  where slug is not null
)
update publications p
set unpublished_at = r.by_then, unpublish_outcome = 'replaced'
from replaced r
where p.id = r.id and r.by_then is not null;
