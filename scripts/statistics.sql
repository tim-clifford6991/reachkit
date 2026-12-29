-- The counts behind /ai-search-statistics (src/app/(public)/_library/statistics.ts): read-only, totals only.
-- Run the shared start followed by one numbered part. Only finished free scans count, one per website,
-- without the websites that asked to be removed.

-- The shared start.
with s as (
  select distinct on (s.domain) s.domain, s.smoke, s.report r,
         coalesce(s.finished_at, s.created_at) as at
  from scans s
  where s.tier = 'free' and s.status = 'done' and s.report->>'complete' = 'true'
    and not exists (select 1 from domain_blocks b where b.domain = s.domain)
  order by s.domain, coalesce(s.finished_at, s.created_at) desc
), a as (
  select distinct on (lower(q->'question'->>'search'), coalesce(s.r->'locale'->>'country','US'))
         s.domain, s.at, lower(q->'question'->>'search') as search, q->'cell' as cell,
         (select sp from jsonb_array_elements(s.r->'serps') with ordinality x(sp, n)
           where x.n = (q->'question'->>'n')::int) as serp
  from s, jsonb_array_elements(case jsonb_typeof(s.r->'aiAnswers'->'rows') when 'array' then s.r->'aiAnswers'->'rows' else '[]' end) q
  where q->'cell'->>'kind' in ('answered','no_answer')
  order by lower(q->'question'->>'search'), coalesce(s.r->'locale'->>'country','US'), s.at desc
)

-- 1. AI answers shown.
select count(*) as searches, count(distinct domain) as websites, min(at)::date as first_day, max(at)::date as last_day,
       count(*) filter (where cell->>'kind' = 'answered') as with_ai_answer,
       round(100.0 * avg((cell->>'kind' = 'answered')::int), 1) as pct
from a;

-- 2. The business linked.
select count(*) as ai_answers, count(distinct domain) as websites,
       count(*) filter (where cell->>'namesCustomer' = 'true') as link_the_website,
       round(100.0 * avg((cell->>'namesCustomer' = 'true')::int), 1) as pct,
       (select count(*) from (select domain from a where cell->>'kind' = 'answered' group by domain
          having bool_or(cell->>'namesCustomer' = 'true')) z) as websites_linked_at_least_once
from a where cell->>'kind' = 'answered';

-- 3. Linked, but not in the first ten results. A result page holding Google's own redirect addresses is left out, as its sites cannot be read.
, c as (
  select a.domain, a.search, d.cited,
         exists (select 1 from jsonb_array_elements(a.serp->'value'->'organic') o
                 where (o->>'position')::int <= 10 and (o->>'domain' = d.cited or o->>'domain' like '%.' || d.cited)) as in_top_ten
  from a, jsonb_array_elements_text(a.cell->'citedDomains') d(cited)
  where a.cell->>'kind' = 'answered' and a.serp->>'kind' = 'measured' and d.cited <> 'google.com'
    and jsonb_array_length(a.serp->'value'->'organic') >= 8
    and not exists (select 1 from jsonb_array_elements(a.serp->'value'->'organic') g where g->>'domain' = 'google.com')
)
select count(distinct search) as ai_answers, count(distinct domain) as websites, count(*) as cited_sites,
       count(*) filter (where not in_top_ten) as not_in_top_ten,
       round(100.0 * avg((not in_top_ten)::int), 1) as pct
from c;

-- 4. Well-known sites linked.
, t(site) as (values ('reddit.com'), ('youtube.com'), ('wikipedia.org'), ('facebook.com'), ('quora.com'), ('linkedin.com'), ('instagram.com'), ('yelp.com'), ('tripadvisor.com'))
select t.site, count(*) as ai_answers, count(distinct a.domain) as websites,
       count(*) filter (where a.cell->'citedDomains' ? t.site) as linking_it,
       round(100.0 * avg((a.cell->'citedDomains' ? t.site)::int), 1) as pct
from a cross join t where a.cell->>'kind' = 'answered' group by t.site order by pct desc;

-- 5. Readers blocked. Needs only `s`; left off the page, because a zero over chosen websites proves little.
select count(*) as websites, count(*) filter (where smoke) as test_scans, min(at)::date as first_day, max(at)::date as last_day,
       count(*) filter (where jsonb_array_length(r->'blockedAgents') > 0) as block_one_or_more,
       round(100.0 * avg((jsonb_array_length(r->'blockedAgents') > 0)::int), 1) as pct
from s where r->'robots'->>'kind' = 'measured' and jsonb_typeof(r->'blockedAgents') = 'array';
