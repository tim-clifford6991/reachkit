-- What the registrar last said of a bought name's email address: who must confirm it, by when, and whether the name is switched off for it.
-- Only adds. Apply after 20270102100000 and before the deploy whose code reads it.
begin;
set local lock_timeout = '3s';

alter table public.name_orders
  add column confirm_email text,
  add column confirm_by timestamptz,
  add column confirmed_at timestamptz,
  add column offline_at timestamptz;

comment on column public.name_orders.confirm_email is 'The address the registrar wrote to, as Vercel gave it. Emptied once it is confirmed.';
comment on column public.name_orders.confirm_by is 'The registrar''s own last day to confirm it, as Vercel gave it.';
comment on column public.name_orders.confirmed_at is 'When the daily check first read it as confirmed. The check goes on until then, and until offline_at is empty.';
comment on column public.name_orders.offline_at is 'When the name was found switched off after its last day to confirm; empty again once it resolves.';

commit;
