// BUILD §9 — what holds a page from going live, in the one order it is named, and the one sentence for each: every screen
// and mail reads both here, so no two of them name a different reason.
import type { CopyKey } from "../copy/index.ts";

/** What holds every page of a site, first match wins: ReachKit's own stop outranks the customer's
 * causes, and `unread` is last, since a cause that was read is truer than one that could not be. */
export const SITE_HOLDS = ["reachkit_stopped", "unpaid", "ended", "homepage_waiting", "address_waiting", "publishing_paused", "destination_broken", "unread"] as const;
export type SiteHold = (typeof SITE_HOLDS)[number];

/** `checks` holds one page alone, until its text passes. */
export type PageHold = SiteHold | "checks";

export const HELD_COPY_KEY = {
  reachkit_stopped: "next-publish.stopped",
  unpaid: "next-publish.unpaid",
  ended: "next-publish.ended",
  homepage_waiting: "next-publish.homepage-waiting",
  address_waiting: "next-publish.address-waiting",
  publishing_paused: "next-publish.paused",
  destination_broken: "next-publish.destination-broken",
  unread: "next-publish.unread",
  checks: "next-publish.checks",
} as const satisfies Record<PageHold, CopyKey>;
