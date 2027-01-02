-- One row per name a customer with no website chose: what it costs, whether it is paid, and how far we are with buying it.
-- Only adds. Apply after 20270101190000 and before the deploy whose code reads it: the purge names this table.
begin;
set local lock_timeout = '3s';

create table public.name_orders (
  id uuid default gen_random_uuid() not null,
  user_id uuid references public.users(id),
  email text not null,
  name text not null,
  quote_usd numeric(8,2) not null,
  next_usd numeric(8,2) not null,
  state text default 'chosen' not null,
  paid_eur integer,
  invoice_id text,
  registrant jsonb,
  order_id text,
  refund_eur integer,
  held_because text,
  failed_because text,
  lost_mails smallint default 0 not null,
  chosen_at timestamptz default now() not null,
  paid_at timestamptz,
  details_at timestamptz,
  terms_accepted_at timestamptz,
  held_at timestamptz,
  ordered_at timestamptz,
  registered_at timestamptz,
  placed_at timestamptz,
  failed_at timestamptz,
  all_back_at timestamptz,
  refunded_at timestamptz,
  constraint name_orders_pkey primary key (id),
  constraint name_orders_state_known check (state in ('chosen', 'paid', 'details', 'ordered', 'registered', 'failed')),
  constraint name_orders_failed_because_known check (failed_because in ('taken', 'price', 'refused')),
  constraint name_orders_name_is_lower check (name = lower(name)),
  constraint name_orders_paid_is_whole check (state = 'chosen' or (user_id is not null and invoice_id is not null and paid_eur > 0)),
  constraint name_orders_details_are_held check (state <> 'details' or (registrant is not null and details_at is not null)),
  constraint name_orders_registrant_is_forgotten check (registrant is null or (state <> 'registered' and refunded_at is null)),
  constraint name_orders_refund_within_paid check (refund_eur between 0 and paid_eur)
);
-- One name per paid account, until its money went back; and no name bought for two.
create unique index name_orders_one_per_account on public.name_orders (user_id) where state = 'registered' or refunded_at is null;
create unique index name_orders_one_holder on public.name_orders (name) where state in ('ordered', 'registered');

comment on table public.name_orders is 'A customer''s chosen domain name, from the choice to the registration or the money back. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';
comment on column public.name_orders.user_id is 'Null until the payment: a name is chosen before the account exists.';
comment on column public.name_orders.quote_usd is 'The registry''s price for the first year, as last quoted; next_usd is a later year''s.';
comment on column public.name_orders.registrant is 'The owner''s name, address, email and phone for the registry. Emptied once the name is registered or the money is back.';
comment on column public.name_orders.terms_accepted_at is 'When the name''s owner accepted the registrar''s terms. Nothing is bought while it is null.';
comment on column public.name_orders.order_id is 'The registrar''s order, or `test` where the payment was not a live one and nothing was bought.';
comment on column public.name_orders.placed_at is 'When the registered name was on the site and its customer told.';
comment on column public.name_orders.refund_eur is 'A cheaper second name''s difference, owed once that name is registered.';
comment on column public.name_orders.held_because is 'Why the last try bought nothing though the name is free: Vercel''s code, or `contact.<field>` for a detail of the owner the registry refused, which waits for new details. Never a value.';
comment on column public.name_orders.lost_mails is 'How many of the two mails about a name that could not be bought have gone.';
comment on column public.name_orders.all_back_at is 'When it was settled that the whole first payment goes back and the plan ends; stored before either.';

alter table public.name_orders enable row level security;
revoke all on public.name_orders from anon, authenticated;
grant select, insert, update, delete on public.name_orders to service_role;

-- The one way to `ordered`, taken before anything is spent: under one lock, so two runs never both buy and the day's limit holds.
create function public.name_order_claim(p_id uuid, p_usd numeric, p_at timestamptz, p_cap integer) returns text
    language plpgsql
    set search_path to ''
    as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('name_orders', 0));
  if (select count(*) from public.name_orders
        where ordered_at >= date_trunc('day', p_at at time zone 'UTC') at time zone 'UTC') >= p_cap then
    return 'capped';
  end if;
  if exists (select 1 from public.name_orders o join public.name_orders mine on mine.id = p_id
               where o.id <> p_id and o.name = mine.name and o.state in ('ordered', 'registered')) then
    return 'taken';
  end if;
  update public.name_orders set state = 'ordered', ordered_at = p_at, quote_usd = p_usd, order_id = null
    where id = p_id and state = 'details' and terms_accepted_at is not null;
  return case when found then 'claimed' else 'held' end;
end;
$$;
revoke all on function public.name_order_claim(uuid, numeric, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.name_order_claim(uuid, numeric, timestamptz, integer) to service_role;

commit;
