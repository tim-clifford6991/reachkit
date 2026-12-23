-- Lets the code stop naming a publishing mode. Expand-only: applied BEFORE the deploy, since that code inserts a
-- publication without `mode` (NOT NULL, no default) and calls both functions without `p_mode`. The code before it still works.
set lock_timeout = '3s';

alter table publications alter column mode set default 'autopilot';

reset lock_timeout;

create or replace function save_publishing_settings(
  p_site_id uuid,
  p_veto_hours integer,
  p_publish_time time,
  p_timezone text,
  -- `[{ "draft_id": uuid, "veto_deadline": timestamptz, "clear_told": bool }]`
  p_drafts jsonb
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  touched integer;
begin
  update public.sites set
    veto_hours = p_veto_hours,
    publish_time = p_publish_time,
    timezone = p_timezone
  where id = p_site_id;

  with rows as (
    select
      (entry ->> 'draft_id')::uuid as draft_id,
      (entry ->> 'veto_deadline')::timestamptz as veto_deadline,
      (entry ->> 'clear_told')::boolean as clear_told
    from jsonb_array_elements(coalesce(p_drafts, '[]'::jsonb)) as entry
  )
  update public.drafts set
    veto_deadline = rows.veto_deadline,
    -- Clearing the record holds the page until the customer has been told again on the pair now in force.
    told = case when rows.clear_told then null else drafts.told end
  from rows
  where drafts.id = rows.draft_id and drafts.site_id = p_site_id;

  get diagnostics touched = row_count;
  return touched;
end;
$$;

create or replace function apply_setup_choice(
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
             config = null,
             health = 'expired',
             hostname = p_hostname,
             hostname_state = case when p_hostname is null then null else 'pending_dns' end,
             hostname_checked_at = null
       where id = v_destination_id;
    end if;
    return v_destination_id;
  end if;

  insert into public.destinations (site_id, kind, config, health, hostname, hostname_state)
  values (
    p_site_id,
    p_kind,
    null,
    'expired',
    p_hostname,
    -- A host nobody has pointed yet is waiting for DNS; a destination with no host of its own has no such state.
    case when p_hostname is null then null else 'pending_dns' end
  )
  returning id into v_destination_id;

  return v_destination_id;
end;
$$;

revoke all on function save_publishing_settings(uuid, integer, time, text, jsonb) from public, anon, authenticated;
grant execute on function save_publishing_settings(uuid, integer, time, text, jsonb) to service_role;
revoke all on function apply_setup_choice(uuid, text, text) from public, anon, authenticated;
grant execute on function apply_setup_choice(uuid, text, text) to service_role;
