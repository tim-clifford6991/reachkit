// A customer who paid on Monday evening and connected on Tuesday: the free page they read waits for the next hour, so every screen names a time today.
import type { AppAccount } from "@/app/(account)/app/_session/account";
import { seedSite, sql, WEEK_ZERO_PUBLISHING } from "./seed";

export const FIRST_PAGE_ACCOUNT: AppAccount = Object.freeze({
  userId: "00000000-0000-0000-0000-0000000000ac",
  siteId: "00000000-0000-0000-0000-0000000000bc",
  domain: "cornercafe.test",
  createdAt: new Date("2026-09-07T20:00:00.000Z"),
  timeZone: "Europe/Berlin",
});

export const FIRST_PAGE_DRAFT_ID = "00000000-0000-0000-0000-0000000000dc";

export function seedFirstPageAccount(): void {
  seedSite(FIRST_PAGE_ACCOUNT, {
    drafts: [{ id: FIRST_PAGE_DRAFT_ID, state: "in_review", title: "Where to have breakfast near the station", scheduledIn: 0, meta: { free_page: true, first_page: true, next_from: "2026-09-10" } }],
    publish: true,
    publishing: WEEK_ZERO_PUBLISHING,
  });
  // Written 20 minutes before the sweep's clock, with its window ending on it.
  sql(
    `update sites set created_at = '2026-09-07T20:00:00.000Z', setup_completed_at = '2026-09-07T20:10:00.000Z' where id = '${FIRST_PAGE_ACCOUNT.siteId}'; ` +
      `update drafts set veto_deadline = '2026-09-08T12:00:00.000Z', transitions = '[{"from":"generating","to":"in_review","at":"2026-09-08T11:40:00.000Z","actor":{"kind":"system","job":"draft/generate"}}]'::jsonb where id = '${FIRST_PAGE_DRAFT_ID}';`
  );
}
