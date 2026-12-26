// A live page written before the rival rules, read again from its own row at 0¢: which sentences break them, and the
// least that takes each out. A page the customer edited is theirs, and one written since carries `meta.rivalScope`:
// the battery already asked both rules of it.
import type { MarketFactRead } from "./rules/brief";
import { checkRivalNegative, checkRivalScope, namedRivals, type NamedRival } from "./rules/rivals";
import { sentencesOf, withoutReferenceLists } from "./rules/text";
import type { RuleFailure } from "./rules/types";

/** What `meta.rivalScope` holds on a page the rival rules were asked of when it was written. */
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

/** The outside facts a row recorded, as the rules read them. */
export function factsOf(value: unknown): MarketFactRead[] {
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
        ...(Array.isArray(fact.sums) ? { sums: fact.sums.filter((sum): sum is string => typeof sum === "string") } : {}),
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
