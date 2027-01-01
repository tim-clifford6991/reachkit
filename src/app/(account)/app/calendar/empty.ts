// SPEC §7 — why a date holds no page: one account per date, from a closed set of causes in one fixed order.
//
// **"Nothing worth publishing" is a proven arm, never the fallback.** A day nobody can account for has its own words:
// folding it into the supply arm would tell a customer their market is empty on a day the product merely broke.
import type { CopyKey } from "@/lib/presentation/copy";
import type { SiteHold } from "@/lib/presentation/stopped";

/** One account per date, total. */
export type EmptyAccount =
  | { cause: "page_cannot_go_live"; state: "skipped" | "unpublished" }
  | { cause: "customer_change_holds_pages"; setting: SiteHold }
  | { cause: "page_held" }
  /** Supply is zero because there was never a market to use up: "used up" is false here. */
  | { cause: "supply_unmeasured" }
  | { cause: "supply_exhausted" }
  | { cause: "unattributed" };

export type EmptyCause = EmptyAccount["cause"];
type SupplyCause = "supply_unmeasured" | "supply_exhausted";
/** The causes a card or a pane words on the day itself. */
export type DayCause = Exclude<EmptyCause, SupplyCause>;

/** What is known about one empty date. Every member is required: a cause not established is stated `false` or `null`. */
export interface EmptyFacts {
  /** A draft on this date in a state that occupies no date (`STAGE_OF` maps both to `null`), or `null`. */
  pageCannotGoLive: "skipped" | "unpublished" | null;
  /** What holds every page of the site, or `null`. */
  customerChangeHoldsPages: SiteHold | null;
  /** A page was planned for this date and was held, so it still goes live on a later one: never `pageCannotGoLive`. */
  pageHeld: boolean;
  /** `0` where no ready row is left, **read**; `null` where that is not proven, which fires no supply arm. */
  unusedSupply: number | null;
  /** Whether that zero is a market used up (`true`) or one never measured (`false`); `null` fires neither. */
  supplyMeasured: boolean | null;
}

/** A fact about the site's market, not about one date: the calendar states it once, at its top. */
export function isSupplyCause(cause: EmptyCause): cause is SupplyCause {
  return cause === "supply_unmeasured" || cause === "supply_exhausted";
}

/** The pane's line for each cause with one; a held site's line is its setting's own. */
export const EMPTY_COPY_KEY: Readonly<Record<Exclude<DayCause, "customer_change_holds_pages">, CopyKey>> = {
  page_cannot_go_live: "calendar.empty.page-cannot-go-live",
  page_held: "calendar.empty.page-held",
  unattributed: "calendar.empty.unexplained",
};

/** The first cause that holds. A cause that says why the page did not go out outranks one that says only that it did not. */
export function accountFor(facts: EmptyFacts): EmptyAccount {
  if (facts.pageCannotGoLive !== null) return { cause: "page_cannot_go_live", state: facts.pageCannotGoLive };
  if (facts.customerChangeHoldsPages !== null) return { cause: "customer_change_holds_pages", setting: facts.customerChangeHoldsPages };
  if (facts.pageHeld) return { cause: "page_held" };
  // `null` is not zero: a depth nobody could read falls to the last arm.
  if (facts.unusedSupply === 0 && facts.supplyMeasured !== null) return { cause: facts.supplyMeasured ? "supply_exhausted" : "supply_unmeasured" };
  return { cause: "unattributed" };
}
