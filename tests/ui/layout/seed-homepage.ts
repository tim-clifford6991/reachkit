// A bakery with no website: setup not yet saved, no name bought. `homepage-states.ts` takes it on to its live homepage.
import type { AppAccount } from "@/app/(account)/app/_session/account";
import { sql } from "./seed";
import { ACCESS_ENDS_ON } from "./seed-rows";

export const HOMEPAGE_ACCOUNT: AppAccount = Object.freeze({
  userId: "00000000-0000-0000-0000-0000000000ad",
  siteId: "00000000-0000-0000-0000-0000000000bd",
  domain: "cornerbakery.test",
  createdAt: new Date("2026-09-07T20:00:00.000Z"),
  timeZone: "America/Chicago",
});

export function seedHomepageAccount(): void {
  const { userId, siteId } = HOMEPAGE_ACCOUNT;
  sql(
    `insert into users (id, email, plan_status, paid_through) values ('${userId}', 'layout-sweep-homepage@example.com', 'active', '${ACCESS_ENDS_ON}'); ` +
      `insert into sites (id, user_id, market) values ('${siteId}', '${userId}', '{"homepage":{}}'::jsonb); ` +
      // Website Setup open to visitors, so its first screen is swept and not its redirect.
      `insert into ops_events (kind, code, read) values ('website_setup', 'open', 'starts');`
  );
}
