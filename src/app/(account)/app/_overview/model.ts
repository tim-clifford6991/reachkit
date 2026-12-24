// BUILD §4.5 — what Overview states, in one shape: the page in review, the
// connect arm, what went live last, the supply line and the needs-you items.
// `assembleOverview` is pure: facts in, model out; `store.ts`
// supplies the facts.
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HealthReason } from "@/lib/publish/types";
import { readAlerts, type Alert, type Overflow, type WaitingItem } from "./alerts";
import { readSupplyStatement, type SupplyFacts, type SupplyStatement } from "./supply";
import { readWaitingPage, type WaitingPage, type WaitingPageFacts } from "./waiting";

export interface OverviewModel {
  /** Today, the instant the header's date and the connect day count are read at. */
  today: Date;
  /** The page the shell's *Waiting for you* card names, or `null`. */
  waitingPage: WaitingPage | null;
  /** The page that went live last, and when; `null` where none has. */
  lastLive: LastLive | null;
  /** REQ-095's one statement, never two. Absent where there is nothing to say about supply; `null` where it could not be read. */
  supply?: SupplyStatement | null;
  /** The address to connect, or a live one visitors cannot open; `null` while it works. */
  connect: AddressWaiting | null;
  /** At most two (§4.5: "up to two alerts"). */
  alerts: readonly Alert[];
  /** The technical issues left over after the cap, counted on their own. */
  issuesOverflow?: Overflow;
}

/** The hosted address still waiting for its DNS record, and the one record
 *  that connects it. Until it is live no page can go live. */
export interface AddressWaiting {
  hostname: string;
  record: DnsRecord;
  /** When the domain list was last asked about the host, or `null`. */
  checkedAt: Date | null;
  /** When the hosted destination was made, the day the count starts. */
  since: Date | null;
  /** Live once, and its last check found it broken: the one sentence, not the first-time steps. */
  broken: boolean;
  /** Why the last check left it waiting or broken, as stored. */
  reason: HealthReason | null;
}

/** The page that went live last: the customer's own title for it, and the
 *  moment its publication recorded. */
export interface LastLive {
  title: string;
  at: Date;
}

/** Everything Overview reads, before it is a model. */
export interface OverviewFacts {
  today: Date;
  waitingPage?: WaitingPageFacts | null;
  lastLive?: LastLive | null;
  supply: SupplyFacts | null;
  connect?: AddressWaiting | null;
  waiting: readonly WaitingItem[];
}

export function assembleOverview(facts: OverviewFacts): OverviewModel {
  const waitingPage = facts.waitingPage == null ? null : readWaitingPage(facts.waitingPage);
  // The card's page leaves the review alerts; a page that needs the customer stays, so the head still asks for it.
  const { alerts, issuesOverflow } = readAlerts(
    waitingPage === null
      ? facts.waiting
      : facts.waiting.filter((item) => item.kind !== "pending_veto" || item.href !== waitingPage.href),
    facts.today
  );
  const supply = facts.supply === null ? null : readSupplyStatement(facts.supply);
  return {
    today: facts.today,
    waitingPage,
    lastLive: facts.lastLive ?? null,
    ...(supply === undefined ? {} : { supply }),
    connect: facts.connect ?? null,
    alerts,
    ...(issuesOverflow ? { issuesOverflow } : {}),
  };
}
