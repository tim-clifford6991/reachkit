-- What someone with no website gave before paying: who they are, and the checkout they have open. The name they chose is the `name_orders` row of the same id.
-- Only adds. Apply after 20270102100000 and before the deploy whose code reads it: the purge and the nightly forgetting name this table.
begin;
set local lock_timeout = '3s';

create table public.site_starts (
  id uuid default gen_random_uuid() not null,
  user_id uuid references public.users(id),
  email text not null,
  business text not null,
  country text not null,
  language text not null,
  place text,
  checkout_id text,
  ours boolean default false not null,
  created_at timestamptz default now() not null,
  constraint site_starts_pkey primary key (id)
);
create index site_starts_user_id_idx on public.site_starts (user_id);
create index site_starts_email_idx on public.site_starts (email);
create index site_starts_unpaid_idx on public.site_starts (created_at) where user_id is null;

comment on table public.site_starts is 'A website started before its payment. Deleted after 30 days where nobody paid, and with the account where somebody did. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
comment on column public.site_starts.user_id is 'The account its payment opened; null until then.';
comment on column public.site_starts.place is 'The town they serve, empty where they sell everywhere, null where they gave none.';
comment on column public.site_starts.checkout_id is 'The newest Stripe checkout. It is closed before another opens, so two tabs never pay twice.';
comment on column public.site_starts.ours is 'We opened it, for a business on a call: it goes on to payment while visitors can start none.';

alter table public.site_starts enable row level security;
revoke all on public.site_starts from anon, authenticated;
grant select, insert, update, delete on public.site_starts to service_role;

commit;
