// The six stage handles of one scan and the producers that record its transitions on the scan's own row (`scans.stage_events`), where setup's
// progress reads them back (`deep/progress.ts`). No word a customer reads appears here: the handles are internal.
import { dbAdmin, type Json } from "@/lib/db";
import { BATTERY } from "@/lib/config/constants";
import { isBusinessKind, type BusinessKind } from "@/lib/market/kinds";
import { isCountry, type Country } from "@/lib/locale/locales";
import type { Ending } from "./ceilings";

// ── StageName, STAGES ────────────────────────────────────────────────────

/** Internal handles; every word a visitor reads comes from the copy registry. */
export type StageName =
  | "reading_your_site" // own fetches: home + detected pricing page
  | "reading_access_rules" // robots.txt and the home document's reader rules
  | "reading_your_market" // profile + keyword_suggestions → market set + the 12 questions
  | "checking_your_presence" // ranked_keywords@50
  | "asking_the_twelve" // 12 live organic SERPs, with their AI overviews
  | "scoring"; // drivers, score, band, problems, first page

/** One entry per `StageName`, in order: `satisfies Record<StageName, true>` refuses to build if the union and this list diverge, and `STAGES` derives from its keys. */
const STAGE_ORDER = {
  reading_your_site: true,
  reading_access_rules: true,
  reading_your_market: true,
  checking_your_presence: true,
  asking_the_twelve: true,
  scoring: true,
} satisfies Record<StageName, true>;

/** Exactly the six handles above, in order. */
export const STAGES: readonly StageName[] = Object.freeze(Object.keys(STAGE_ORDER) as StageName[]);

// Runtime half of the six-stage assertion, at module load.
if (STAGES.length !== 6) {
  throw new Error(`src/lib/scan/stages.ts: expected exactly 6 stages, found ${STAGES.length}.`);
}
if (new Set(STAGES).size !== STAGES.length) {
  throw new Error("src/lib/scan/stages.ts: STAGES contains a duplicate stage name.");
}

// ── StageEvent ───────────────────────────────────────────────────────────

/** What a finished stage already knew, for the screen to fill its card with:
 *  counts and short labels only, never page text or a vendor payload. */
export interface StageSummary {
  /** Pages the site's crawl read; never 0, which would read as measured. */
  pagesRead?: number;
  category?: string;
  /** The kind of business the market read, so the screen names it before the report. */
  kind?: BusinessKind;
  /** Who buys, as the report's reading words it: a phrase, never cut. */
  buyer?: string;
  /** The town a local site sells in; absent for a site that sells wider. */
  place?: string;
  /** How far a site with no town sells, and the country that reach is read in. */
  reach?: "national" | "international";
  country?: Country;
  readers?: { google: "in" | "out"; ai: "in" | "out" };
  searches?: readonly { words: string; onPageOne: boolean }[];
}

export const CATEGORY_MAX = 60;
const BUYER_MAX = 200;
const PLACE_MAX = 60;
const WORDS_MAX = 80;

const isReader = (value: unknown): value is "in" | "out" => value === "in" || value === "out";

/** A summary as the log may hold it: each field kept only where it is well
 *  formed and inside its cap, and nothing at all where no field is left. */
export function asSummary(value: unknown): StageSummary | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const out: { -readonly [K in keyof StageSummary]: StageSummary[K] } = {};
  if (typeof v.pagesRead === "number" && Number.isInteger(v.pagesRead) && v.pagesRead >= 1) out.pagesRead = v.pagesRead;
  if (typeof v.category === "string" && v.category.trim() !== "" && v.category.length <= CATEGORY_MAX) out.category = v.category;
  if (typeof v.kind === "string" && isBusinessKind(v.kind)) out.kind = v.kind;
  // Past its cap a phrase is dropped, never cut, so the screen never shows half of one.
  if (typeof v.buyer === "string" && v.buyer.trim() !== "" && v.buyer.length <= BUYER_MAX) out.buyer = v.buyer;
  if (typeof v.place === "string" && v.place.trim() !== "" && v.place.length <= PLACE_MAX) out.place = v.place;
  if (v.reach === "national" || v.reach === "international") out.reach = v.reach;
  if (isCountry(v.country)) out.country = v.country;
  const readers = v.readers as Record<string, unknown> | null | undefined;
  if (typeof readers === "object" && readers !== null && isReader(readers.google) && isReader(readers.ai)) {
    out.readers = { google: readers.google, ai: readers.ai };
  }
  if (Array.isArray(v.searches)) {
    const searches = v.searches
      .filter(
        (s): s is { words: string; onPageOne: boolean } =>
          typeof s === "object" && s !== null && typeof s.words === "string" && s.words !== "" && s.words.length <= WORDS_MAX && typeof s.onPageOne === "boolean"
      )
      .slice(0, BATTERY.QUESTIONS)
      .map((s) => ({ words: s.words, onPageOne: s.onPageOne }));
    if (searches.length > 0) out.searches = searches;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export type StageEvent =
  | { stage: StageName; done: boolean; summary?: StageSummary }
  | { ending: Ending }; // terminal

// ── The producers ────────────────────────────────────────────────────────

/** One line per stage transition, entry and exit only. */
function logStageTransition(scanId: string, stage: StageName, done: boolean): void {
  console.log(JSON.stringify({ event: "stage_transition", scanId, stage, done }));
}

/** Records one event on the scan's log. A failed recording logs and returns: a pass is never taken down by its own progress. "No event after the ending" is `append_scan_stage_event`'s `where`, so it cannot be raced. */
async function publish(scanId: string, event: StageEvent): Promise<void> {
  try {
    const { error } = await dbAdmin().rpc("append_scan_stage_event", {
      p_scan_id: scanId,
      p_event: event as unknown as Json,
    });
    if (error !== null) throw new Error(error.message);
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: "stage_event_not_recorded",
        scanId,
        detail: error instanceof Error ? error.message : String(error),
      })
    );
    return;
  }
}

/** Reports a stage's entry, as `runScan` starts a unit of measurable work. */
export async function enterStage(scanId: string, stage: StageName): Promise<void> {
  await publish(scanId, { stage, done: false });
  logStageTransition(scanId, stage, false);
}

/** Reports a stage's exit; never called for a stage the ceilings cut off. */
export async function exitStage(scanId: string, stage: StageName, summary?: StageSummary): Promise<void> {
  const kept = asSummary(summary);
  await publish(scanId, kept === undefined ? { stage, done: true } : { stage, done: true, summary: kept });
  logStageTransition(scanId, stage, true);
}

/** Reports the one terminal `Ending`; a second call is a no-op by the append's own guard. */
export async function emitEnding(scanId: string, ending: Ending): Promise<void> {
  await publish(scanId, { ending });
}
