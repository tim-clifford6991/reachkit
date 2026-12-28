-- Removes one table, five columns and one function that hold nothing and serve nothing, and trims old re-score runs.
-- Apply AFTER the deploy that stops naming them. It raises, and changes nothing, if any of them holds a value.
begin;
set local lock_timeout = '3s';

-- Held to the end, so nothing is written between the check and the drop.
lock table public.sites, public.drafts, public.destinations, public.known_content, public.vendor_days, public.danger_tickets
  in access exclusive mode;

do $$
declare
  held text;
begin
  select string_agg(name, ', ') into held from (
    select 'danger_tickets' as name where exists (select 1 from public.danger_tickets)
    union all select 'drafts.veto_token_used_at' where exists (select 1 from public.drafts where veto_token_used_at is not null)
    union all select 'destinations.config' where exists (select 1 from public.destinations where config is not null)
    union all select 'vendor_days.domain' where exists (select 1 from public.vendor_days where domain <> '')
    union all select 'vendor_days.estimated_cents' where exists (select 1 from public.vendor_days where estimated_cents is not null)
    union all select 'known_content.headings' where exists (select 1 from public.known_content where headings <> '')
  ) as found;
  if held is not null then
    raise exception 'Not empty, so nothing was dropped: %', held;
  end if;
end;
$$;

drop table public.danger_tickets;

drop function public.redeem_veto_token(text, timestamptz);
alter table public.drafts drop column veto_token_used_at;

-- It wrote `config = null`; without this, finishing setup would fail once the column is gone.
create or replace function public.apply_setup_choice(
  p_site_id uuid,
  p_kind text,
  p_hostname text default null
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_destination_id uuid;
  v_kind text;
  v_hostname text;
begin
  -- The site row's lock serialises two presses, so the second sees the first's destination.
  perform 1 from public.sites where id = p_site_id for update;
  if not found then
    raise exception 'apply_setup_choice: no site % exists', p_site_id;
  end if;

  select id, kind, hostname into v_destination_id, v_kind, v_hostname
    from public.destinations
   where site_id = p_site_id and deleted_at is null
   for update;

  if v_destination_id is not null then
    if v_kind is distinct from p_kind or lower(v_hostname) is distinct from lower(p_hostname) then
      update public.destinations
         set kind = p_kind,
             health = 'expired',
             hostname = p_hostname,
             hostname_state = case when p_hostname is null then null else 'pending_dns' end,
             hostname_checked_at = null
       where id = v_destination_id;
    end if;
    return v_destination_id;
  end if;

  insert into public.destinations (site_id, kind, health, hostname, hostname_state)
  values (
    p_site_id,
    p_kind,
    'expired',
    p_hostname,
    -- A host nobody has pointed yet is waiting for DNS; a destination with no host of its own has no such state.
    case when p_hostname is null then null else 'pending_dns' end
  )
  returning id into v_destination_id;

  return v_destination_id;
end;
$$;
alter table public.destinations drop column config;

-- `domain` was in the key and always '', so the shorter key holds the same rows apart.
alter table public.vendor_days
  drop constraint vendor_days_one_row,
  drop column domain,
  drop column estimated_cents,
  add constraint vendor_days_one_row unique (vendor, day, kind);
comment on table public.vendor_days is
  'What each vendor billed: usage per UTC day (DataForSEO from its balance, Anthropic from its cost report) and one fixed row per vendor per month. dbAdmin()-only; default-deny; no anon/authenticated policy by design.';

-- `search` was built from the title and the empty headings, so it is built again from the title: the same words at the same places.
alter table public.known_content drop column search;
alter table public.known_content drop column headings;
alter table public.known_content
  add column search tsvector generated always as (to_tsvector('simple', title)) stored;
create index known_content_search on public.known_content using gin (search);
comment on column public.known_content.search is
  'The title, for the full-text half of the topic search. Generated, so no writer can forget it.';

-- Answered runs older than 30 days. Kept past that: the newest, the one the guard counts unreadable scans against, and every
-- run at the derivation last answered, which is how the re-score knows it is settled. `account/daily` keeps it trimmed.
delete from public.rescore_runs r
 where r.requested_at < now() - interval '30 days'
   and r.finished_at is not null
   and r.id is distinct from (select id from public.rescore_runs order by requested_at desc, id desc limit 1)
   and r.id is distinct from (select id from public.rescore_runs
        where finished_at is not null and error is null and scans_unreadable is not null order by requested_at desc, id desc limit 1)
   and r.derivation is distinct from (select derivation from public.rescore_runs
        where finished_at is not null and derivation is not null order by requested_at desc, id desc limit 1);

commit;
