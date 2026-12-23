-- supabase/migrations/20261223120000_fetches_free_spend_since.sql
--
-- SPEC §0 *Stop: cap*: free work (every call on a scan with no site: free
-- scans, corrections, part retries and the free page) stops at its share of
-- the fixed day, so strangers cannot spend the day paying customers' passes
-- need. The cost seam reads this before a free call once the day's total
-- has reached that share (`src/lib/costs/index.ts`).
--
-- Expand-only: one new function, the shape and grants of
-- `fetches_spend_since`. `fetches.site_id` is null exactly for a scan with
-- no site, filled on insert by `fetches_attribute`.

create or replace function fetches_free_spend_since(p_since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(f.cost_cents), 0)::numeric(12,4)
  from public.fetches f
  where f.created_at >= p_since
    and f.site_id is null;
$$;

revoke all on function fetches_free_spend_since(timestamptz) from public;
revoke all on function fetches_free_spend_since(timestamptz) from anon;
revoke all on function fetches_free_spend_since(timestamptz) from authenticated;
grant execute on function fetches_free_spend_since(timestamptz) to service_role;
