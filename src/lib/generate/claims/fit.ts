// SPEC §0 *Stop: unsupported* — the one judgement of what a page states that nothing known supports, in any language.
//
// **What is asked, and of what.** The page's sentences — its title (unless the title rule makes it name the business),
// body, short answer, table rows and FAQ answers, never the code-built Sources list — are sent, numbered, beside the
// knowledge base, the pack's own passages and its market claims. The small tier answers with the indexes of those that
// claim of the business, a rival, a test, a person or a rank what none of them supports: the sentences named back are
// the page's own, and no word the model wrote is kept.
//
// **A check that cannot decide does not fail a page.** No knowledge base, or no sentence, passes at no cost. A model
// that did not answer and the spend ceiling both resolve to `unrun`, which the battery reads as failed on every
// business sentence (`brandSentences`, `../rules/index.ts`), so the fit drop removes them and the page is never stopped
// for it.
import { z } from "zod";
import { FIT_CHECK_MAX_SENTENCES } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import { llm } from "@/lib/llm";
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { brandTokens, namesBrand } from "../rules/brand";
import type { MarketFactRead } from "../rules/brief";
import { rivalsNamedIn } from "../rules/rivals";
import { headingsOf, renderOf, sentencesOf } from "../rules/text";
import type { PromptKnowledge } from "../voice/profile-block";

export type FitVerdict =
  | { state: "passed" }
  /** The page's own sentences, as written. */
  | { state: "failed"; sentences: string[] }
  | { state: "unrun"; reason: "llm_unavailable" | "cap_hit" };

/** The one call site this module reaches the model at. */
export const FIT_CHECK_CALL_SITE = "generate.fit_check";

/** The one wording the fit check judges by and the writer is told, so what is written and what is checked cannot drift. */
export const UNSUPPORTED_CLAIM =
  "An unsupported claim states as fact something that what is known does not support. Of the business: what it is, " +
  "sells or costs, on what terms, for which use, audience or market, or a step, a timeline or a result it promises, " +
  "where what is known about it does not say so — for example, calling it the best software of a category what is " +
  "known about it never places it in, or naming a product, a price or a date it never states. Of a competing product: " +
  "what it has, lacks, covers or costs, where no claim read about it says so. A test, a trial or a case study the page " +
  "says happened; a person quoted or named; a rank the page gives itself, such as \"#1\" or the best of a category. A " +
  "sentence that explains the topic in general, of no business or named product, and names no person, test or rank, " +
  "makes no such claim.";

/** `claims` is asked for because naming the category makes the model compare it with the knowledge base; it is never kept. */
const FIT_CHECK_SCHEMA = z.strictObject({
  unsupported: z.array(z.strictObject({ index: z.number().int(), claims: z.string() })),
});

const TABLE_LINE_RE = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE_RE = /^[ \t|:-]+$/;
const LINK_LINE_RE = /^[ \t]*(?:[-*+]|\d+\.)?[ \t]*\[[^\]]+\]\([^)]+\)[ \t]*$/;

/** What a page is read as: its title, its words and the FAQ stored beside it. */
export interface FitPage {
  title: string;
  markdown: string;
  businessName: string | null;
  domain: string;
  /** The title rule requires the title to name the business, so it claims no fit. */
  titleOwed?: boolean;
  faq?: readonly { answer: string }[];
}

/** The sentences the judgement reads: the title, each sentence and table row of the body, and each FAQ answer's, once
 *  each, in order. A line that is only a link claims nothing. */
export function pageSentences(a: FitPage): string[] {
  const lines = a.markdown.split("\n");
  const prose = lines.filter((line) => !TABLE_LINE_RE.test(line) && !LINK_LINE_RE.test(line)).join("\n");
  const rows = lines
    .filter((line) => TABLE_LINE_RE.test(line) && !TABLE_RULE_RE.test(line))
    .map((line) => renderOf(line).replace(/\s+/g, " ").trim());
  const faq = (a.faq ?? []).flatMap((entry) => sentencesOf(entry.answer).map((sentence) => sentence.text));
  const all = [...(a.titleOwed === true ? [] : [a.title]), ...sentencesOf(prose).map((sentence) => sentence.text), ...rows, ...faq];
  return [...new Set(all.filter((text) => text !== ""))].slice(0, FIT_CHECK_MAX_SENTENCES);
}

/** The page's sentences that name the business or speak as it: what a judgement with no answer fails, so the fit drop
 *  removes what it would have read before the judgement read the whole page. */
export function brandSentences(a: FitPage & {
  /** The page's language: a sentence in its business's own voice ("we", "our") is read too. */
  language?: Language;
  /** `pack.claims`: a sentence that makes one of their rivals the better pick for a need is an honest concession, not a claim of fit. */
  claims?: readonly MarketFactRead[];
}): string[] {
  const tokens = brandTokens(a);
  const pack = a.language === undefined ? undefined : languagePack(a.language), own = pack?.ownVoice;
  const rivals = (a.claims ?? []).flatMap((claim) => [claim.product, claim.about].flatMap((name) => (name ? [{ domain: URL.canParse(claim.url) && name === claim.product ? hostOf(claim.url) : name.toLowerCase(), name }] : [])));
  // After the concession the business may only be what the rival is compared with; any other claim is still checked.
  const conceded = (text: string, at = pack?.prefersRival.exec(text)?.index ?? 0): boolean =>
    rivalsNamedIn(text.slice(0, at), rivals).length > 0 && ![text.slice(0, at), text.slice(at).replace(/\b(?:than|over)\s+\S+/gi, "")].some((part) => namesBrand(part, tokens) || own?.test(part) === true);
  return pageSentences({ ...a, faq: [] }).filter((text) => (namesBrand(text, tokens) || own?.test(text) === true) && !conceded(text));
}

export async function fitCheck(
  c: CostContext,
  a: FitPage & {
    claims?: readonly MarketFactRead[];
    /** The business's own passages the writer was handed, word for word. */
    facts?: readonly string[];
    /** The knowledge base the writer was handed; absent where nothing is known of the business. */
    knowledge: PromptKnowledge | undefined;
    /** `sites.market`: a sentence that places the business in its own market is supported by it. */
    market?: unknown;
  }
): Promise<FitVerdict> {
  if (a.knowledge === undefined) return { state: "passed" };
  const sentences = pageSentences(a);
  if (sentences.length === 0) return { state: "passed" };

  // The ceiling is read before the call, never after.
  if (c.capHit()) return { state: "unrun", reason: "cap_hit" };

  const verdict = await llm(c, {
    site: FIT_CHECK_CALL_SITE,
    tier: "haiku",
    schema: FIT_CHECK_SCHEMA,
    instructions: ["task"],
    input: {
      task:
        "`sentences` are taken from a page written for the business in `business`, in any language. What is known: " +
        "`knowledge`, everything known about that business — what it sells, who it serves, the problems it solves, " +
        "how it differs, and its proof; `facts`, passages read off its own pages; `sources`, passages read off public " +
        "pages, each with its `url` and, where known, the `product` whose own page it is or the product it is `about`; " +
        "`market`, where given, is the market it is in, and placing the business in that market or among its named " +
        "rivals is supported. " +
        UNSUPPORTED_CLAIM +
        " Find the sentences that make an unsupported claim. A sentence in the first person speaks as `business`. A " +
        "sentence that says what `knowledge`, `facts` or `sources` say, in other words, is supported. Where you are not " +
        "sure, do not list it. Answer only with the JSON object {unsupported}: for each such sentence its 0-based " +
        "`index` and, in `claims`, what it states that nothing known supports, in a few words; an empty list where " +
        "there is none.",
      business: { name: a.businessName, domain: a.domain },
      knowledge: a.knowledge,
      facts: a.facts ?? [],
      sources: (a.claims ?? []).map((claim) => ({ passage: claim.passage, url: claim.url, ...(claim.product === undefined ? {} : { product: claim.product }), ...(claim.about === undefined ? {} : { about: claim.about }) })),
      market: a.market ?? null,
      sentences: sentences.map((sentence, index) => ({ index, sentence })),
    },
  });

  if (verdict.kind === "unmeasured") {
    return { state: "unrun", reason: verdict.reason === "not_attempted" ? "cap_hit" : "llm_unavailable" };
  }
  const named = [...new Set(verdict.value.unsupported.map((entry) => entry.index))]
    .map((index) => sentences[index])
    .filter((sentence): sentence is string => sentence !== undefined);
  return named.length === 0 ? { state: "passed" } : { state: "failed", sentences: named };
}

/** A verdict an earlier read reached, kept only for the sentences today's reading of the page still holds: a
 *  sentence dropped since claims nothing (issue 2375). No call is made. */
export function stillAsked(verdict: FitVerdict, page: FitPage): FitVerdict {
  if (verdict.state !== "failed") return verdict;
  const asked = new Set(pageSentences(page)), headings = new Set(headingsOf(page.markdown));
  // A question heading claims nothing and is never dropped, so it never stops the page; a declarative one is still held.
  const still = verdict.sentences.filter((s) => asked.has(s) && !(headings.has(s) && /\?\s*$/.test(s)));
  return still.length === 0 ? { state: "passed" } : { state: "failed", sentences: still };
}
