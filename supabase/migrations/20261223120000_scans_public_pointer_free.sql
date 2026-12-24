-- The public pointer (`scans.is_current`) names a domain's newest finished free scan, never a customer's paid one.
-- Applied AFTER the deploy whose code reads a site's own scans by site id; the code before it finds them by this pointer.
set lock_timeout = '3s';

update public.scans set is_current = false where is_current and tier <> 'free';

update public.scans s set is_current = true
  from (
    select distinct on (domain) id, domain
      from public.scans
     where tier = 'free' and status in ('done', 'degraded') and stopped_reason <> 'failed' and report is not null
     order by domain, coalesce(finished_at, created_at) desc
  ) newest
 where s.id = newest.id
   and not exists (select 1 from public.scans c where c.domain = newest.domain and c.is_current);

reset lock_timeout;
