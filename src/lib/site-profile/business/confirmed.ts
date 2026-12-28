// SPEC §5 and §7 — the readings behind the confirmed business profile Settings › Your business draws and the writer uses.
//
// **It decides nothing.** `./confirm.ts` applies the customer's decisions
// and is pure; `./edits.ts` moves the row. This file fetches the readings
// those two need and composes them. Each read fails soft, alone: a query that
// fails must not blank the others, and the screen states which parts have not been read.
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
   * a **screen**: it draws the crawl's reading and the customer corrects it
   * again. It is not right for the **writer**, where "we could not read what
   * they removed" and "they removed nothing" are the difference between a
   * page that is generic and a page that names a service they deleted. So
   * the two states are distinguishable, and
   * `src/lib/generate/voice/confirmed.ts` is what acts on the difference.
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

/** A string off the stored report blob, or `""`. Every field is read
 *  defensively: a blob written by an older pass may not carry one. */
function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A list of strings off the blob, with anything else dropped. */
function list(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** The market reading off a stored report's `market.value.profile`, or `null` where the pass could not measure the market.
 *  Read off the blob: the market module's type would put the language-model seam into both screens (`./confirm.ts`). */
function marketReadingOf(profile: unknown): MarketReading | null {
  if (profile === null || typeof profile !== "object") return null;
  const p = profile as Record<string, unknown>;
  const reading: MarketReading = {
    job: text(p.job),
    offeringType: text(p.offeringType),
    audienceTerms: list(p.audienceTerms),
    vocabulary: list(p.vocabulary),
  };
  // A profile with nothing in any of the four is not a reading.
  const empty =
    reading.job === "" &&
    reading.offeringType === "" &&
    reading.audienceTerms.length === 0 &&
    reading.vocabulary.length === 0;
  return empty ? null : reading;
}

/** The market as the site's newest pass that measured it read it, first or Monday's, or `null`. */
async function newestMarketProfile(siteId: string): Promise<unknown> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("profile:report->market->value->profile")
    .eq("site_id", siteId)
    .not("report->market->value->profile", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error !== null) throw new Error(`business profile: scans read failed: ${error.message}`);
  return data?.[0]?.profile ?? null;
}

/** Before the site's first pass, the free scan it was bought from is the market reading that stands. */
async function currentMarketProfile(domain: string): Promise<unknown> {
  if (domain === "") return null;
  const { readCurrentReport } = await import("@/lib/scan/report");
  const market = (await readCurrentReport(domain))?.market;
  return market === undefined || market.kind === "unmeasured" ? null : market.value.profile;
}

/**
 * The three readings behind one site's confirmed business profile.
 *
 * `domain` keys the crawl's reading (`site_profiles` is shared with free
 * scans of the same domain) and `siteId` keys the other two — which is the
 * whole reason the customer's decisions are a table of their own: one
 * account's corrections can never reach a stranger's report.
 */
export async function readConfirmedBusiness(a: { siteId: string; domain: string }): Promise<ConfirmedReadings> {
  const [profile, market, edits, knowledge] = await Promise.all([
    soft(async () => {
      const { readSiteProfile } = await import("../store");
      return a.domain === "" ? null : readSiteProfile(a.domain);
    }),
    soft(async () => (a.siteId === "" ? null : await newestMarketProfile(a.siteId)) ?? (await currentMarketProfile(a.domain))),
    soft(async () => {
      const { readBusinessEdits } = await import("./edits");
      return a.siteId === "" ? null : readBusinessEdits(a.siteId);
    }),
    soft(async () => {
      const { readStoredKnowledge } = await import("../knowledge/store");
      return a.domain === "" ? null : readStoredKnowledge(a.domain);
    }),
  ]);

  const { NO_EDITS } = await import("./types");
  const { NO_KNOWLEDGE } = await import("../knowledge/types");
  return {
    profile,
    market: marketReadingOf(market),
    edits: edits ?? NO_EDITS,
    knowledge: knowledge ?? NO_KNOWLEDGE,
    editsRead: edits !== null,
  };
}
