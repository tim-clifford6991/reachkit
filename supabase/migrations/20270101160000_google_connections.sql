-- One row per site and kind of Google connection: the founder's own account, read-only. Only adds.
-- Apply after 20270101150000 and before the deploy whose code reads it: the purge names this table.
begin;
set local lock_timeout = '3s';

create table public.google_connections (
  site_id uuid not null references public.sites(id),
  kind text not null,
  state text default 'none' not null,
  sealed_token text,
  properties text[] default '{}' not null,
  connected_at timestamptz,
  checked_at timestamptz,
  read_at timestamptz,
  reading jsonb,
  attempt_hash text,
  attempt_at timestamptz,
  attempt_from text,
  constraint google_connections_pkey primary key (site_id, kind),
  constraint google_connections_kind_known check (kind in ('search_console')),
  constraint google_connections_state_known check (state in ('none', 'connected', 'no_match', 'ended')),
  constraint google_connections_token_while_connected check ((state = 'connected') = (sealed_token is not null)),
  constraint google_connections_attempt_from_known check (attempt_from in ('setup', 'settings')),
  constraint google_connections_reading_is_object check (jsonb_typeof(reading) = 'object')
);
comment on table public.google_connections is 'A site''s connection to its founder''s own Google account, one row a kind. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
comment on column public.google_connections.sealed_token is 'Google''s refresh token, AES-256-GCM sealed under its own HKDF label. Held only while connected.';
comment on column public.google_connections.checked_at is 'When Google was last asked. Later than read_at where the last reading could not be made.';
comment on column public.google_connections.attempt_hash is 'SHA-256 of the state of the one sign-in under way; cleared by the first return that names it.';

alter table public.google_connections enable row level security;
revoke all on public.google_connections from anon, authenticated;
grant select, insert, update, delete on public.google_connections to service_role;

commit;
