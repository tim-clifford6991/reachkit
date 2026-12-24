-- Drops seven columns that no code, function, policy, view or script reads or writes. The data in them is not kept.
-- Apply AFTER the deploy that stops writing them. `publish_delivered` named two of them, so it is replaced first:
-- dropping those alone would fail every delivery.
begin;
set local lock_timeout = '3s';

create or replace function publish_delivered(p_id uuid, p_row jsonb, p_replaced uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  r public.publications := jsonb_populate_record(null::public.publications, p_row);
begin
  update public.publications set
    delivery_state = r.delivery_state,
    published_at = r.published_at,
    live_url = r.live_url,
    made_live_by_us = r.made_live_by_us,
    verify_due_at = r.verify_due_at,
    search_reading = coalesce(r.search_reading, search_reading)
  where id = p_id;
  update public.publications set unpublished_at = r.published_at, unpublish_outcome = 'replaced'
  where id = any(p_replaced) and published_at is not null and unpublished_at is null;
end;
$$;

alter table publications
  drop column remote_id,
  drop column seo_written;
alter table destinations
  drop column publish_capable,
  drop column stamp_capable;
alter table domain_blocks drop column blocked_at;
alter table churned_contacts drop column invited_at;
alter table users drop column last_seen_at;

commit;
