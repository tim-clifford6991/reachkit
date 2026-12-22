-- Drops the billing columns nothing reads: Stripe holds the country and the VAT number, and no place is ever freed.
-- Applied AFTER the deploy whose code stops naming them; the code before it writes two and filters on the third.
set lock_timeout = '3s';

-- Dropping `freed_at` drops the partial index that keeps two checkouts off one place, so its replacement stands first.
create unique index offer_spots_place_key on offer_spots (place);
alter table offer_spots drop column freed_at;
-- `src/lib/account/offer/store.ts` reads a taken place by this name.
alter index offer_spots_place_key rename to offer_spots_place_held_key;

comment on table offer_spots is
  'The founder places: one row per place a paid checkout took, never freed. '
  'No FK to users so the purge frees nothing. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';

alter table users
  drop column billing_country,
  drop column vat_number;

reset lock_timeout;
