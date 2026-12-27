// The founder in setup whose site was bought from its free first page. Its address is in `seed.ts`'s `EMAIL_OF`.
import type { AppAccount } from "@/app/(account)/app/_session/account";
import { exampleState } from "@/lib/free-page/example";
import { sql } from "./seed";

export const FREE_PAGE_ACCOUNT: AppAccount = Object.freeze({
  userId: "00000000-0000-0000-0000-0000000000ab",
  siteId: "00000000-0000-0000-0000-0000000000bb",
  domain: "harbourlane.test",
  createdAt: new Date("2026-09-05T06:00:00.000Z"),
  timeZone: "Europe/London",
});

export function seedFreePageAccount(): void {
  const { userId, siteId, domain, timeZone } = FREE_PAGE_ACCOUNT;
  const state = exampleState("example-flow-page");
  if (state?.kind !== "flow" || state.standing.kind !== "page") throw new Error("seed-free-page: the example page is gone");
  const record = JSON.stringify({ page: state.standing.page }).replaceAll("'", "''");
  sql(`insert into users (id, email, plan_status, paid_through) values ('${userId}', 'layout-sweep-free-page@example.com', 'active', now() + interval '1 year');`);
  sql(
    `with bought as (insert into scans (domain, tier, status, free_page_state, free_page_title, free_page_markdown, first_page) values ('${domain}', 'first_page', 'done', 'written', 'Written', 'Written.', '${record}'::jsonb) returning id) ` +
      `insert into sites (id, user_id, domain, timezone, provisioned_from_scan_id) select '${siteId}', '${userId}', '${domain}', '${timeZone}', id from bought;`
  );
}
