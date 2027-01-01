-- A Google connection reads one property or one profile, the one its founder chose. Only adds, and checks no row already there:
-- one that still holds several is asked to choose. Apply after the deploy of this file, since the code before it can write several.
begin;
set local lock_timeout = '3s';

alter table public.google_connections
  add constraint google_connections_one_property check (cardinality(properties) <= 1) not valid;
comment on column public.google_connections.properties is 'The one Search Console property, or Google''s id of the one profile, that the founder chose; empty until they do. Nothing a profile says is kept.';

commit;
