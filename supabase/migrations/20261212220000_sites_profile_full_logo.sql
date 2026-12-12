-- site_profiles.logo_full_* — the full brand logo the free scan keeps beside the square mark.
--
-- The landing's band draws a site's full logo, else its mark (DESIGN §2 Logo route). The scan reads it off the
-- home document (`src/lib/site-profile/full-logo.ts`) and keeps it only when the artwork names the company and is
-- legible on one tile, which `logo_full_tone` says: `light` artwork needs a dark tile, `dark` a light one.
-- The mark's columns are untouched.
--
-- Bounded here as in code, as the mark is: 64 KiB and a sniffed type, because `/scans/logo/{domain}?full` serves
-- `logo_full_type` as the response's `Content-Type`. The four columns are null together.
--
-- Expand only. Rule 3a: the `sites` topic with the `profile` sub-token. Depends on `20260924120000_sites_profile_logo.sql`.

set lock_timeout = '3s';

alter table site_profiles
  add column logo_full_image bytea,
  add column logo_full_type text,
  add column logo_full_source text,
  add column logo_full_tone text,
  add constraint site_profiles_logo_full_size check (logo_full_image is null or octet_length(logo_full_image) <= 65536),
  add constraint site_profiles_logo_full_type check (
    logo_full_type is null
    or logo_full_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/x-icon', 'image/svg+xml')
  ),
  add constraint site_profiles_logo_full_tone check (logo_full_tone is null or logo_full_tone in ('light', 'dark')),
  add constraint site_profiles_logo_full_whole check (
    (logo_full_image is null) = (logo_full_type is null)
    and (logo_full_image is null) = (logo_full_source is null)
    and (logo_full_image is null) = (logo_full_tone is null)
  );

comment on column site_profiles.logo_full_image is
  'The site''s full brand logo as the free scan read it, kept only when it names the company and is legible. '
  'Null draws the mark in logo_image.';
comment on column site_profiles.logo_full_tone is
  'light: the artwork needs a dark tile; dark: a light tile.';

reset lock_timeout;
