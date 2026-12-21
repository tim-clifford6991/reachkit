-- supabase/migrations/20261221120000_sites_setup_finish_retry.sql
--
-- Pressing Finish again after a finish that failed part-way completes setup. The first press committed the
-- destination row, so a second insert hit `destinations_one_live_per_site` and every retry was a 500. The function now
-- reuses the site's live row: kept as it is for the same kind and host, otherwise reset to the founder's new choice.
--
-- Expand-only, and the file re-runs cleanly: same signature, so the grants and every caller stay as they are.
create or replace function apply_setup_choice(
  p_site_id uuid,
  p_mode text,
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
  -- The site row's lock also serialises two presses, so the second sees the first's destination.
  update public.sites set mode = p_mode where id = p_site_id;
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
