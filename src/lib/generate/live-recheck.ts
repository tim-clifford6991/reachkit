// SPEC §7 *Live pages re-checked hourly*: a live page written before the rival rules is read again from its own row,
// at 0¢. A sentence that breaks them is removed, alone, in a new version at the same address through the fact-change
// correction (never a row edit, ADR-080); the page is never taken down for it. A page the customer edited is theirs,
// and one written since carries `meta.rivalScope`: the battery already asked both rules of it.
import type { MarketFactRead } from "./rules/brief";
import { checkRivalNegative, checkRivalScope, namedRivals, type NamedRival } from "./rules/rivals";
import { sentencesOf, withoutReferenceLists } from "./rules/text";
import type { RuleFailure } from "./rules/types";

/** What `meta.rivalScope` holds on a page the rival rules of issue 1485
 *  were asked of when it was written. */
export const RIVAL_SCOPE_VERSION = 1;

/** One live page as its row stores it. */
export interface StoredLivePage {
  draftId: string;
  liveUrl: string;
  markdown: string;
  faq: readonly { question: string; answer: string }[];
  rivals: readonly NamedRival[];
  marketFacts: readonly MarketFactRead[];
}

/** What the two rules find on a stored page. Pure. */
export function recheckLivePage(page: StoredLivePage): RuleFailure[] {
  const markdown = withoutReferenceLists(page.markdown);
  return [
    checkRivalScope({ markdown, rivals: page.rivals, facts: page.marketFacts }),
    checkRivalNegative({ markdown, faq: page.faq, rivals: page.rivals, facts: page.marketFacts }),
  ].filter((failure): failure is RuleFailure => failure !== null);
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

function factsOf(value: unknown): MarketFactRead[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const fact = record(item);
    if (typeof fact.url !== "string" || typeof fact.passage !== "string") return [];
    return [
      {
        url: fact.url,
        passage: fact.passage,
        ...(typeof fact.kind === "string" ? { kind: fact.kind } : {}),
        ...(typeof fact.product === "string" ? { product: fact.product } : {}),
        ...(typeof fact.about === "string" ? { about: fact.about } : {}),
        ...(typeof fact.plan === "string" || fact.plan === null ? { plan: fact.plan as string | null } : {}),
      },
    ];
  });
}

/**
 * The page as the rules read it, from its draft's `meta`: the pack's claims
 * where the pack was stored (each with the rival whose page it is), else the
 * market facts recorded beside it; the rivals the pack named, with the names
 * its market gave them. `null` for a page the rules have nothing to ask of —
 * one the customer edited, one already checked when it was written, or one
 * with no rival.
 */
export function storedLivePage(row: {
  draftId: string;
  liveUrl: string;
  markdown: string;
  meta: unknown;
  competitors: readonly string[];
}): StoredLivePage | null {
  const meta = record(row.meta);
  if (typeof meta.first_edited_at === "string" || meta.rivalScope === RIVAL_SCOPE_VERSION) return null;
  const pack = record(meta.pack);
  const business = record(pack.business);
  const domains = Array.isArray(business.rivals) ? business.rivals.filter((rival): rival is string => typeof rival === "string") : [...row.competitors];
  const rivals = namedRivals(domains, business.market ?? null);
  if (rivals.length === 0) return null;
  const claims = factsOf(pack.claims);
  const faq = Array.isArray(meta.faq)
    ? meta.faq.flatMap((item) => {
        const entry = record(item);
        return typeof entry.question === "string" && typeof entry.answer === "string" ? [{ question: entry.question, answer: entry.answer }] : [];
      })
    : [];
  return {
    draftId: row.draftId,
    liveUrl: row.liveUrl,
    markdown: row.markdown,
    faq,
    rivals,
    marketFacts: claims.length > 0 ? claims : factsOf(meta.marketFacts),
  };
}

/** One failing claim's span, removed alone: the sentence, or its whole line where nothing else stands there. */
export interface ClaimSpan {
  place: "body" | "answer";
  text: string;
}

const BARE_LINE = /^[ \t]*(?:[-*+>]|\d+[.)])?[ \t]*$/;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;

/** The least that takes the failing sentence out: a prose sentence, its whole line where nothing else stands there, or
 *  in a table or list the one cell or item that fails on its own, so every row and item stays listed. */
function spanIn(page: StoredLivePage, markdown: string, sentence: string): string | null {
  const raw = sentencesOf(withoutReferenceLists(markdown)).find((each) => each.text === sentence)?.raw.trim();
  if (raw === undefined || raw === "" || !markdown.includes(raw)) return null;
  if (raw.includes("\n")) {
    const alone = (text: string) => text.trim() !== "" && recheckLivePage({ ...page, markdown: text, faq: [] }).length > 0;
    for (const line of raw.split("\n")) {
      const cell = TABLE_ROW.test(line) ? line.split("|").slice(2, -1).find(alone) : alone(line) ? `${line}\n` : undefined;
      if (cell !== undefined && markdown.includes(cell)) return cell;
    }
    return null;
  }
  const line = markdown.split("\n").find((each) => each.includes(raw));
  if (line !== undefined && BARE_LINE.test(line.replace(raw, ""))) return markdown.includes(`${line}\n`) ? `${line}\n` : line;
  return markdown.includes(` ${raw}`) ? ` ${raw}` : raw;
}

/** The spans whose removal leaves the page passing both rules, or `null` where a failing sentence cannot be found. Pure. */
export function failingClaims(page: StoredLivePage): ClaimSpan[] | null {
  const spans: ClaimSpan[] = [];
  let { markdown, faq } = page;
  // Each rule names its first failing sentence, so the page is read again after each removal.
  for (let round = 0; round < 20; round++) {
    const failure = recheckLivePage({ ...page, markdown, faq })[0];
    if (failure === undefined) return spans;
    const sentence = failure.detail !== undefined && "sentence" in failure.detail ? failure.detail.sentence : undefined;
    if (sentence === undefined) return null;
    const body = spanIn(page, markdown, sentence);
    const answer = body === null ? faq.map((pair) => spanIn(page, pair.answer, sentence)).find((text) => text !== null) ?? null : null;
    // The correction swaps each span in the live words, so one that only a removal created is not used.
    if (body !== null ? !page.markdown.includes(body) : answer !== null && !page.faq.some((pair) => pair.answer.includes(answer))) return null;
    if (body !== null) markdown = markdown.split(body).join("");
    else if (answer !== null) faq = faq.map((pair) => ({ ...pair, answer: pair.answer.split(answer).join("") }));
    else return null;
    spans.push({ place: body !== null ? "body" : "answer", text: (body ?? answer)! });
  }
  return null;
}

export interface RecheckOutcome {
  checked: number;
  /** Each failing page, by address, with its correction's outcome. */
  corrected: { liveUrl: string; outcome: string }[];
}

export interface RecheckDeps {
  livePages: () => Promise<StoredLivePage[]>;
  /** Enters a new version with only these spans removed; returns the outcome. */
  correct: (page: StoredLivePage, spans: readonly ClaimSpan[], at: Date) => Promise<string>;
}

/** Every live page read again, and each that fails corrected. A failed read changes nothing; one correction is tried
 *  per live version, so a version set aside is not bought again each hour. */
export async function correctFailingPages(a: { now: Date; deps?: RecheckDeps }): Promise<RecheckOutcome> {
  const deps = a.deps ?? (await defaultDeps());
  const pages = await deps.livePages();
  const outcome: RecheckOutcome = { checked: pages.length, corrected: [] };
  for (const page of pages) {
    if (recheckLivePage(page).length === 0) continue;
    const spans = failingClaims(page);
    const done = spans === null ? "left:not_found" : await deps.correct(page, spans, a.now).catch((error: unknown) => `left:${error instanceof Error ? error.message : "error"}`);
    outcome.corrected.push({ liveUrl: page.liveUrl, outcome: done });
  }
  console.log(JSON.stringify({ event: "live_rival_recheck", ...outcome }));
  return outcome;
}

interface LiveRow {
  draft_id: string;
  live_url: string | null;
  published_at: string;
  site_id: string;
  drafts: { body_md: string | null; meta: unknown } | null;
}

async function defaultDeps(): Promise<RecheckDeps> {
  const { publishDb } = await import("@/lib/publish/db");
  const siteOf = new Map<string, string>();
  return {
    async livePages() {
      const db = publishDb();
      const live = await db
        .from<LiveRow>("publications")
        .select("draft_id, live_url, published_at, site_id, drafts(body_md, meta)")
        .not("published_at", "is", null)
        .is("unpublished_at", null);
      if (live.error !== null || live.data === null) throw new Error(`live-recheck: reading publications: ${live.error?.message ?? "no rows"}`);
      const sites = [...new Set(live.data.map((row) => row.site_id))];
      const competitors = new Map<string, string[]>();
      for (const siteId of sites) {
        const site = await db.from<{ competitors: unknown }>("sites").select("competitors").eq("id", siteId);
        const stored = site.data?.[0]?.competitors;
        competitors.set(siteId, Array.isArray(stored) ? stored.filter((rival): rival is string => typeof rival === "string") : []);
      }
      // An address's newest version is the one it serves.
      const newest = new Map<string, LiveRow>();
      for (const row of live.data) {
        if (row.live_url === null) continue;
        const held = newest.get(row.live_url);
        if (held === undefined || row.published_at > held.published_at) newest.set(row.live_url, row);
      }
      return [...newest.values()].flatMap((row) => {
        if (row.live_url === null || row.drafts === null) return [];
        siteOf.set(row.draft_id, row.site_id);
        const page = storedLivePage({
          draftId: row.draft_id,
          liveUrl: row.live_url,
          markdown: row.drafts.body_md ?? "",
          meta: row.drafts.meta,
          competitors: competitors.get(row.site_id) ?? [],
        });
        return page === null ? [] : [page];
      });
    },
    async correct(page, spans, at) {
      const siteId = siteOf.get(page.draftId)!;
      const { generateStore } = await import("./store");
      const store = generateStore();
      const live = await store.liveVersionAt(siteId, page.liveUrl);
      if (live === null || live.draft.id !== page.draftId) return "left:moved";
      const tried = await publishDb().from<{ from: string | null }>("drafts").select("from:meta->correction->>from").eq("site_id", siteId).eq("opportunity_id", live.draft.opportunity_id);
      if (tried.error !== null) throw new Error(tried.error.message);
      if ((tried.data ?? []).some((row) => row.from === page.draftId)) return "left:tried";
      const [{ opportunityById }, { siteLocale }, { siteSets }, { correctPage }] = await Promise.all([import("@/lib/opportunities"), import("@/lib/locale/site"), import("./recheck"), import("@/lib/fact-changes/correct")]);
      const [site, report, opportunity, locale] = await Promise.all([store.siteFacts(siteId), store.latestReport(siteId), opportunityById(live.draft.opportunity_id), siteLocale(siteId)]);
      if (site === null || report === null || opportunity === null) return "left:no_site";
      const meta = (live.draft.meta ?? {}) as { heading?: unknown; description?: unknown };
      const words = { title: live.draft.title ?? "", heading: typeof meta.heading === "string" ? meta.heading : null, description: typeof meta.description === "string" ? meta.description : null, faq: page.faq, body: page.markdown };
      // A removal is a swap to nothing, so no call is made: 0¢.
      const mentions = spans.map((span) => ({ ...span, set: "rival_claim", fix: { swap: "" } }));
      const world = { ...(await siteSets(siteId, site, report)), opportunity, now: at };
      const done = await correctPage({ siteId, scanId: report.scanId, url: page.liveUrl, live, words, mentions, changes: [], world, language: locale.language, locale, now: at, priorCents: 0, windowless: true });
      return done.outcome;
    },
  };
}
