// BUILD §4.5 — what Overview states, in one shape: the page in review, the
// connect arm, what went live last, the supply line and the page that needs the customer.
// `assembleOverview` is pure: facts in, model out; `store.ts`
// supplies the facts.
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HealthReason } from "@/lib/publish/types";
import type { CopyKey } from "@/lib/presentation/copy";
import { needsYouFirst, type NeedsYou, type WaitingDraft } from "./alerts";
import { readWaitingPage, type WaitingPage, type WaitingPageFacts } from "./waiting";

export interface OverviewModel {
  /** Today, the instant the header's date and the connect day count are read at. */
  today: Date;
  /** The page the shell's *Waiting for you* card names, or `null`. */
  waitingPage: WaitingPage | null;
  /** When a page went live last; `null` where none has. */
  lastLive: Date | null;
  supply: Supply;
  /** The address to connect, or a live one visitors cannot open; `null` while it works. */
  connect: AddressWaiting | null;
  needsYou: NeedsYou | null;
  /** How many technical issues wait on the customer. */
  siteIssues: number;
}

/** What is said of the pages left to write: `quiet` where nothing is, `unread` where the count could not be read. */
export type Supply = { kind: "said"; key: CopyKey } | { kind: "quiet" | "unread" };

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

/** Everything Overview reads, before it is a model. */
export interface OverviewFacts extends Omit<OverviewModel, "waitingPage" | "needsYou"> {
  waitingPage: WaitingPageFacts | null;
  waiting: readonly WaitingDraft[];
}

export function assembleOverview({ waitingPage, waiting, ...facts }: OverviewFacts): OverviewModel {
  return {
    ...facts,
    waitingPage: waitingPage === null ? null : readWaitingPage(waitingPage),
    needsYou: needsYouFirst(waiting, facts.today),
  };
}
