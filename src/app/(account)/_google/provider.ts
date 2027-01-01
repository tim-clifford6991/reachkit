// SPEC §5 *Google Search Console*: the one read behind setup's row and Settings' line, every date already written.
import { cache } from "react";
import { copy } from "@/lib/presentation/copy";
import { formatShortDay } from "@/lib/presentation/format";
import { nextDueAfter, siteZone } from "@/lib/scan/weekly/week";
import { appAccount, isDemoAccount } from "../app/_session/account";

export interface GoogleModel {
  state: "none" | "connected" | "no_match" | "ended";
  domain: string;
  /** What stands under the line until it changes: no match, access ended, or the last check not measured. */
  line: string | null;
  /** While connected, what was last read, or that the next check reads it first. */
  read: string;
}

/** `null` draws nothing: closed for this account, no website of their own, or the live demo. */
export const readGoogle = cache(async function readGoogle(): Promise<GoogleModel | null> {
  const asked = await appAccount();
  if (!asked.ok || isDemoAccount(asked.account) || asked.account.homepage !== undefined || asked.account.domain === "") return null;
  const { connectionsPossible, openFor, standingOf } = await import("@/lib/google/connection");
  if (!connectionsPossible()) return null;
  const { pageAccount } = await import("@/lib/account/identity");
  if (!openFor((await pageAccount())?.email ?? "")) return null;

  const { siteId, domain, timeZone } = asked.account, zone = siteZone(timeZone);
  const { state, checked_at, read_at } = await standingOf(siteId);
  const day = (at: string | null): string => (at === null ? "" : formatShortDay(new Date(at), zone));
  const next = formatShortDay(nextDueAfter({ at: new Date(), zone }), zone), date = day(checked_at);
  const unread = state === "connected" && checked_at !== null && checked_at !== read_at;
  return {
    state,
    domain,
    line: state === "no_match" ? copy("settings.google.no-match", { domain }) : state === "ended" ? copy("settings.google.ended", { date }) : unread ? copy("settings.google.unread", { date, next }) : null,
    read: read_at === null ? copy("settings.google.connected", { date: next }) : copy("settings.google.read", { date: day(read_at), next }),
  };
});
