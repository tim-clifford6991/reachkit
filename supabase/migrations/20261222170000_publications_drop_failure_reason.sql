-- Drops `publications.failure_reason`, which nothing reads: a failed delivery's reason is on the draft's `transitions`.
-- Apply AFTER the deploy that stops writing it. `publish_delivered` named the column, so it is replaced first:
-- dropping the column alone would fail every delivery.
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
    remote_id = r.remote_id,
    made_live_by_us = r.made_live_by_us,
    seo_written = r.seo_written,
    verify_due_at = r.verify_due_at,
    search_reading = coalesce(r.search_reading, search_reading)
  where id = p_id;
  update public.publications set unpublished_at = r.published_at, unpublish_outcome = 'replaced'
  where id = any(p_replaced) and published_at is not null and unpublished_at is null;
end;
$$;

alter table publications drop column failure_reason;

comment on column publications.merged_into is
  'Historic, no writer: the publication a merged page''s address answers 301 to. Read by the hosted edge and the page record.';

commit;
