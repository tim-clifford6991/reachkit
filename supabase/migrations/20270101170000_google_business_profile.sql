-- A second kind of Google connection: the founder's own Business Profile. Only widens the kinds a row may be.
-- Apply after 20270101160000 and before the deploy whose code writes it.
begin;
set local lock_timeout = '3s';

alter table public.google_connections
  drop constraint google_connections_kind_known,
  add constraint google_connections_kind_known check (kind in ('search_console', 'business_profile'));
comment on column public.google_connections.properties is 'What the connection reads: the Search Console properties, or Google''s id of the one profile, empty until the founder chooses it. Nothing a profile says is kept.';

commit;
