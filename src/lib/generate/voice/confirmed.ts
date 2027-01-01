// SPEC §7 — reading the confirmed profile for a prompt.
//
// The one seam between the writer and the confirmed-profile overlay. The three readings are
// `readConfirmedBusiness`'s — the crawl's, the market's and the customer's — and this turns them
// into the bounded block a prompt carries.
//
// **No new model call and no new table.** Two database reads on the draft
// path, both through the read both screens already use.
//
// **It cannot return the derived row.** `promptProfile` takes a
// `BusinessProfile`, which only `confirmedProfile` produces, and
// `confirmedProfile` subtracts the customer's removals every time it runs.
// So "an item the customer removed can never reach a page" is a property of
// the types rather than a rule a writer has to remember — the derived
// reading does not fit through this door.
//
// **A read that fails writes no page from a guess.** The crawl's reading
// missing means the site has not been read, which is a state §7 already has
// a shape for. A failed read of the *customer's corrections* is different,
// and `editsRead` is why it is visible here at all — see
// `confirmedForWriting` below.
import { confirmedProfile } from "@/lib/site-profile/business/confirm";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { ListicleHeld } from "../templates/listicle";
import { readingInForce } from "./market";
import { demoStatements } from "../rules/demo";
import { lapsedOffers } from "./lapsed";
import { promptProfile, type PromptProfile } from "./profile-block";

export interface ConfirmedForWriting {
  /** The bounded block a prompt carries, or `null`. */
  readonly profile: PromptProfile | null;
  /** The passages a page may not quote, so the caller can subtract them from the grounding read
   * (`../pipeline/grounding.ts`'s `allowedFacts`): the ones the customer switched off, and the
   * site's stored demo phrases — a read scoped to one scan may hold a page that repeats a demo
   * line and not the page whose markup marks it as one. */
  readonly factsOff: readonly string[];
  /** What no page may repeat whole: all the customer switched off, and the stored demo phrases that are statements. */
  readonly neverRepeat: readonly string[];
  /** The founder's own answer about who buys (§5's first question), which outranks the buyer a
   * market conclusion inferred (SPEC §6). `null` where they gave none. */
  readonly buyers: string | null;
  /** The founder's own wording of what the business does; `null` where they gave none. */
  readonly job: string | null;
  /** What names a free offer that may be over (`./lapsed.ts`). */
  readonly lapsed: readonly RegExp[];
}

/** What a site with nothing read and nothing refused looks like. The prompt with no profile, and
 * every passage still allowed. */
const NOTHING_CONFIRMED: ConfirmedForWriting = Object.freeze({
  profile: null,
  factsOff: Object.freeze([]),
  neverRepeat: Object.freeze([]),
  buyers: null,
  job: null,
  lapsed: Object.freeze([]),
});

/**
 * The confirmed profile as a prompt may carry it, and the passages the
 * customer refused.
 *
 * **One read, and it is the one both screens use.** `readConfirmedBusiness` is the single path to
 * the three readings — the crawl's, the market's and the customer's — so the writer does not get a
 * third. It costs the draft path one `scans` query the caller has in hand already; that is the
 * price of there being one path rather than two, and it is worth paying, because a second path is
 * how the writer and the screen come to disagree about what a customer confirmed.
 *
 * **A decisions read that failed carries no profile.** `editsRead` is what makes that visible:
 * `edits` falls back to "no decisions", which for a screen is right and for the writer is the one
 * thing that must not happen — rather than write from the uncorrected reading, which may hold an
 * item they removed, the profile is dropped entirely and the page is written without one. A page
 * that is generic is a disappointment; a page that names a service the customer deleted is a
 * promise they never made.
 */
export async function confirmedForWriting(a: {
  siteId: string;
  domain: string;
  /** The site's market in force. Absent, the profile keeps the report's own reading. */
  market?: MarketConclusion | null;
}): Promise<ConfirmedForWriting> {
  const { readConfirmedBusiness } = await import("@/lib/site-profile/business/confirmed");
  const readings = await readConfirmedBusiness({ siteId: a.siteId, domain: a.domain });
  if (!readings.editsRead) return NOTHING_CONFIRMED;

  const { knowledgeOf } = await import("@/lib/site-profile/knowledge/merge");
  const { examplePhrases } = await import("../pipeline/grounding");
  const off = readings.edits.factsOff, examples = readings.knowledge.demoPhrases.flatMap(examplePhrases);
  return {
    profile: promptProfile(
      confirmedProfile({
        profile: readings.profile,
        market: readingInForce(readings.market, a.market ?? null, readings.edits.answers.buyers ?? null),
        edits: readings.edits,
      }),
      knowledgeOf(readings.knowledge, readings.edits)
    ),
    factsOff: [...off, ...examples],
    neverRepeat: [...off, ...demoStatements(examples)],
    buyers: readings.edits.answers.buyers ?? null,
    job: readings.edits.job,
    lapsed: lapsedOffers(readings.knowledge, [readings.edits.job, readings.edits.answers, readings.edits.own, readings.edits.added.products]),
  };
}

/** What a listicle's needs are read from, off stored rows alone: the rivals
 *  in force, the confirmed profile and the scan's passages less the refused
 *  ones. `null` where the site has no row. */
export async function listicleHeldOf(a: { siteId: string; scanId: string }): Promise<ListicleHeld | null> {
  const { readSiteMarket } = await import("@/lib/market/infer/stored");
  const site = await readSiteMarket(a.siteId);
  if (site === null) return null;
  const { allowedFacts, readAllFacts } = await import("../pipeline/grounding");
  const confirmed = await confirmedForWriting({ siteId: a.siteId, domain: site.domain });
  const facts = allowedFacts(await readAllFacts(a), confirmed.factsOff);
  return { rivals: site.competitors, profile: confirmed.profile, passages: facts.map((sourced) => sourced.fact.passage) };
}

/** Just the passages the customer switched off, for a recorded passage looked up again. A failed read refuses nothing. */
export async function refusedPassages(a: { siteId: string }): Promise<readonly string[]> {
  try {
    const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
    return (await readBusinessEdits(a.siteId)).factsOff;
  } catch {
    return [];
  }
}
