// SPEC §5 and §7 — the readings behind the confirmed business profile Your Business draws and the writer uses.
//
// **It decides nothing.** `./confirm.ts` applies the customer's decisions
// and is pure; `./edits.ts` moves the row. This file fetches the readings
// those two need and composes them. For a screen each read fails soft, alone: a query that
// fails must not blank the others, and the screen states which parts have not been read.
import { borneOut } from "@/lib/market/infer/terms";
import type { StoredMarket } from "@/lib/market/infer/types";
import type { SiteProfile } from "../types";
import type { StoredKnowledge } from "../knowledge/types";
import type { BusinessEdits } from "./types";
import type { MarketReading } from "./confirm";

/** The three readings the confirmed profile is made of. */
export interface ConfirmedReadings {
  readonly profile: SiteProfile | null;
  readonly market: MarketReading | null;
  readonly edits: BusinessEdits;
  /** What the pages were read to say; nothing where no read ran. */
  readonly knowledge: StoredKnowledge;
  /**
   * Whether the customer's decisions were actually read.
   *
   * `edits` falls back to `NO_EDITS` when the read fails, which is right for
   * a **screen** and wrong for anything that changes a page: "we could not
   * read what they removed" is not "they removed nothing".
   */
  readonly editsRead: boolean;
}

/** A screen's read: `null` where it could not be made, as where nothing was read yet. */
const soft = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch {
    return null;
  }
};

/**
 * The job, the buyer and the words of the market in force, the founder's own answer about who buys first: the one reading
 * the writer and Your Business are made of. A market the customer has just changed is read off the stored brief until a
 * pass concludes it, and a line no page of the site bears out is none.
 */
export function marketReadingOf(stored: Pick<StoredMarket, "current" | "brief">, founderBuyer: string | null | undefined): MarketReading | null {
  const { current, brief } = stored;
  if (current === null && brief === undefined) return null;
  const assumed = brief?.lines.some((line) => line.about === "job" && line.assumed === true) === true;
  const buyer = (founderBuyer ?? "").trim() || (current === null ? "" : borneOut(current, "buyer"));
  return {
    job: current !== null ? borneOut(current, "job") : assumed ? "" : (brief?.profile.job ?? ""),
    audienceTerms: buyer !== "" ? [buyer] : current === null ? (brief?.profile.audienceTerms ?? []) : [],
    vocabulary: brief?.profile.vocabulary ?? [],
  };
}

/**
 * The three readings behind one site's confirmed business profile.
 *
 * `domain` keys the crawl's reading (`site_profiles` is shared with free
 * scans of the same domain) and `siteId` keys the other two — which is the
 * whole reason the customer's decisions are a table of their own: one
 * account's corrections can never reach a stranger's report.
 *
 * `forWriting`: a failed market, decisions or knowledge read throws, so no page is written without them.
 */
export async function readConfirmedBusiness(a: { siteId: string; domain: string; forWriting?: true }): Promise<ConfirmedReadings> {
  const needed: typeof soft = a.forWriting === true ? (read) => read() : soft;
  const [profile, market, edits, knowledge] = await Promise.all([
    soft(async () => {
      const { readSiteProfile } = await import("../store");
      return a.domain === "" ? null : readSiteProfile(a.domain);
    }),
    needed(async () => {
      const { readSiteMarket } = await import("@/lib/market/infer/stored");
      return a.siteId === "" ? null : readSiteMarket(a.siteId);
    }),
    needed(async () => {
      const { readBusinessEdits } = await import("./edits");
      return a.siteId === "" ? null : readBusinessEdits(a.siteId);
    }),
    needed(async () => {
      const { readStoredKnowledge } = await import("../knowledge/store");
      return a.domain === "" ? null : readStoredKnowledge(a.domain);
    }),
  ]);

  const { NO_EDITS } = await import("./types");
  const { NO_KNOWLEDGE } = await import("../knowledge/types");
  return {
    profile,
    market: market === null ? null : marketReadingOf(market.stored, edits?.answers.buyers),
    edits: edits ?? NO_EDITS,
    knowledge: knowledge ?? NO_KNOWLEDGE,
    editsRead: edits !== null,
  };
}
