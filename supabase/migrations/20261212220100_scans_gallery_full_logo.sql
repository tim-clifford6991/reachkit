-- free_scan_listing.logo_full_tone: whether a listed site keeps a full brand logo, and which tile it reads on
-- (null, `light` or `dark`; DESIGN §2 Logo route). Appended as the last column; every other column, the order,
-- filters, grants and `security_invoker` are kept.
--
-- Rule 3a: the `scans` topic with the `gallery` sub-token. Depends on
-- `20261103120000_scans_gallery_current_score.sql` and `20261212220000_sites_profile_full_logo.sql`.

set lock_timeout = '3s';

create or replace view free_scan_listing with (security_invoker = true) as
select distinct on (s.domain)
       s.domain,
       coalesce(nullif(btrim(p.site_name), ''), s.domain) as company,
       lower(coalesce(nullif(btrim(p.site_name), ''), s.domain)) as company_key,
       c.score,
       s.listing_category as category,
       coalesce(s.finished_at, s.created_at) as scanned_at,
       (p.logo_image is not null) as has_logo,
       p.logo_full_tone
  from scans s
  left join site_profiles p on p.domain = s.domain
  left join scans c on c.domain = s.domain and c.is_current
 where s.tier = 'free'
   and s.status in ('done', 'degraded')
   and s.report is not null
   and s.stopped_reason <> 'site_unreadable'
   and not exists (select 1 from domain_blocks b where b.domain = s.domain)
 order by s.domain, coalesce(s.finished_at, s.created_at) desc;

revoke all on free_scan_listing from anon, authenticated;
grant select on free_scan_listing to service_role;

reset lock_timeout;
