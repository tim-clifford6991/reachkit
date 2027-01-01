// SPEC §5 — what the first check read of the business, while the customer has not answered it: the market in force, what is
// sold and the competitors, each from the row Settings changes. `null` where there is nothing to ask.
import { cache } from "react";
import { BUSINESS_CHECK_DAYS } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { StoredMarket } from "@/lib/market/infer/types";
import { requireSetUpAccount } from "../_session/account";
import { inDemo, spare } from "../_session/demo";
import { formatShortDay } from "@/lib/presentation/format";
import { readOnboarding, readReleaseNotice } from "../_shell/onboarding";
import { readNextDueOn } from "../_shell/provider";
import { MARKET_TOO_SMALL } from "../_shell/remeasure";

export interface BusinessCheckModel {
  /** When the market shown was adopted, which the answer names. */
  adoptedAt: string;
  market: string;
  sells: readonly string[];
  competitors: readonly string[];
  /** With no competitor: whether a check of this market looked for them. */
  looked: boolean;
  /** The day of the next check. */
  due: string;
}

/** The adoption still to be answered: none once it was, once the customer chose both parts, or past `BUSINESS_CHECK_DAYS`. */
function unanswered(stored: StoredMarket, at: Date): string | null {
  const { current, adoptedAt, confirmedAt } = stored;
  if (current === null || adoptedAt === null || confirmedAt !== undefined) return null;
  if (stored.categoryOverridden && stored.rivalsOverridden) return null;
  return at.getTime() - Date.parse(adoptedAt) < BUSINESS_CHECK_DAYS * DAY_MS ? adoptedAt : null;
}

async function read(): Promise<BusinessCheckModel | null> {
  const { siteId, timeZone } = await requireSetUpAccount();
  // Imported at the call: each reaches `@/lib/db`.
  const site = await import("@/lib/market/infer/stored").then((m) => m.readSiteMarket(siteId));
  const adoptedAt = site === null ? null : unanswered(site.stored, now());
  if (site === null || adoptedAt === null) return null;
  const [onboarding, notice] = await Promise.all([readOnboarding(), readReleaseNotice()]);
  // A check under way may change it; one over with its first page unwritten may not. A market too small has its own question.
  if ((onboarding.kind === "running" && !onboarding.waiting) || notice?.key === MARKET_TOO_SMALL) return null;
  const [{ profile }, due] = await Promise.all([import("../settings/business-provider").then((m) => m.readBusiness()), readNextDueOn()]);
  const { current, rivalsCheckedAt } = site.stored;
  return {
    adoptedAt,
    market: site.category ?? current!.category,
    sells: profile.lists.products.map((item) => item.text),
    competitors: site.competitors,
    looked: rivalsCheckedAt !== undefined && Date.parse(rivalsCheckedAt) >= Date.parse(adoptedAt),
    due: formatShortDay(due, timeZone),
  };
}

/** A failed read asks nothing. */
export const readBusinessCheck = cache(async (): Promise<BusinessCheckModel | null> => (inDemo() ? null : read().catch(spare(null))));
