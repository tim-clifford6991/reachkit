-- Drops the customer approval and the publishing mode: Autopilot is the only way a page goes out (SPEC §7).
-- Applied AFTER the deploy whose code stops naming them; the code before it reads all four columns.
set lock_timeout = '3s';

create or replace function publish_transition(
  p_draft_id uuid,
  p_from text,
  p_to text,
  p_record jsonb
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  moved integer;
begin
  update public.drafts set
    state = p_to,
    transitions = coalesce(transitions, '[]'::jsonb) || jsonb_build_array(p_record),
    publishable_since = case
      when p_to in ('in_review', 'approved', 'failed') then coalesce(publishable_since, now())
      when p_to in ('published', 'skipped', 'unpublished') then null
      else publishable_since
    end
  where id = p_draft_id and state = p_from;

  get diagnostics moved = row_count;
  return moved = 1;
end;
$$;

drop function save_publishing_settings(uuid, text, integer, time, text, jsonb);
drop function apply_setup_choice(uuid, text, text, text);

alter table drafts
  drop column approved_at,
  drop column approved_by;
alter table publications drop column mode;
alter table sites drop column mode;

reset lock_timeout;
