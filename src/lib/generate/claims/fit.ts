// SPEC §0 *Stop: unsupported* — the one judgement of what a page states that nothing known supports, in any language.
//
// **What is asked, and of what.** The page's sentences — its title (unless the title rule makes it name the business),
// body, short answer, table rows and FAQ answers, never the code-built Sources list — are sent, numbered, beside the
// knowledge base, the pack's own passages and its market claims. The small tier answers with the indexes of those that
// claim of the business, a rival, a test, a person, a rank or safety what none of them supports: the sentences named back are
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
import { namesBrand } from "../rules/brand";
import type { MarketFactRead } from "../rules/brief";
import { rivalsNamedIn } from "../rules/rivals";
import { headingsOf, renderOf, sentencesOf } from "../rules/text";
import type { PromptProfile } from "../voice/profile-block";

/** `notRun`: the judgement never answered, and code's reading of the business's own sentences stands in for it. */
export type FitVerdict =
  | { state: "passed"; notRun?: true }
  /** The page's own sentences, as written. */
  | { state: "failed"; sentences: string[]; notRun?: true }
  | { state: "unrun"; reason: "llm_unavailable" | "cap_hit" };

/** The one call site this module reaches the model at. */
export const FIT_CHECK_CALL_SITE = "generate.fit_check";

/** The one wording the fit check judges by and the writer is told, so what is written and what is checked cannot drift. */
export const UNSUPPORTED_CLAIM =
  "An unsupported claim states as fact something that what is known does not support. Of the business: what it is, " +
  "sells or costs, on what terms, for which use, audience or market, or a step, a timeline or a result it promises, " +
  "where what is known about it does not say so — for example, calling it the best software of a category what is " +
  "known about it never places it in, or naming a product, a price or a date it never states. Of a competing product: " +
  "what it has, lacks, covers or costs, where no claim read about it says so. Of safety or health, whatever the " +
  "subject: that a thing, a place or an act is or stays safe, carries no risk, or is good or bad for health, where " +
  "nothing known says so — for example, that a heater is safe to leave on overnight. A test, a trial or a case study the page " +
  "says happened; a person quoted or named; a rank the page gives itself, such as \"#1\" or the best of a category. A " +
  "sentence that explains the topic in general, of no business or named product, and names no person, test, rank or " +
  "safety, makes no such claim.";

/** What a suspected claim is of. `other` is where the model puts a sentence that is none of the judgement's business. */
const CLAIM_OF = ["business", "competitor", "test", "person", "rank", "safety", "other"] as const;

/** Asked in this order because a model that must first copy the nearest thing known stops naming what a source states;
 *  only `index`, `of` and `supported` are read. */
const FIT_CHECK_SCHEMA = z.strictObject({
  suspected: z.array(z.strictObject({ index: z.number().int(), claims: z.string(), of: z.enum(CLAIM_OF), nearest: z.string(), supported: z.boolean() })),
});

/** On the free first page, which the business's customers act on: every claim is held to what its passage speaks of. The writer is
 *  told the same words, so what is written and what is checked cannot drift. */
export const REACHES_NO_FURTHER =
  "What is known of most things, of some, of a kind or of another thing is not known of one thing: that a dish is on a menu " +
  "most of which can be made without nuts does not say that this dish can. The same holds for a condition, a place, a time or " +
  "an option the passage names and the sentence leaves out.";

/** `states` and `about` come before `basis`: set side by side, the thing claimed and the thing known of are seen to differ. How far
 *  a sentence reaches and whether that could cost its reader are two answers: a true, harmless line may well join two passages. */
const EACH_CLAIM_SCHEMA = z.strictObject({
  claims: z.array(z.strictObject({ index: z.number().int(), states: z.string(), about: z.string(), basis: z.enum(["no_claim", "same", "wider", "none"]), misleads: z.boolean() })),
});
type EachClaim = z.infer<typeof EACH_CLAIM_SCHEMA>["claims"][number];

/** What the page may not say: what nothing says of the business, and what goes further than its passage to a reader's cost. */
const goesTooFar = (claim: EachClaim): boolean => claim.basis === "none" || (claim.basis === "wider" && claim.misleads);

const EACH_CLAIM_TASK =
  "`sentences` are from a page a business is to put on its own website, in any language; one in the first person speaks as `business`. " +
  "`knowledge`, `facts` and `market` are everything known about it, and `sources` what public pages say. Take every sentence, one at a time and in order, and return it in " +
  "`claims`: its 0-based `index`; `states`, in a few words, the claim in it that goes furthest, naming the thing it is made of, or empty where it makes none; `about`, what the passage closest " +
  "to that claim says and of what, in at most twelve of its own words, or empty; `basis`; and `misleads`. " +
  "`basis` is `no_claim`, where the sentence states nothing of the business that could be true or false: it asks, invites, tells the reader what to do, or speaks of this page itself; " +
  "`same`, where that passage, or several read together, say it of that very thing, in other words, another language or more detail; `wider`, where they say it only of something " +
  "wider, of some of it or of something else; `none`, where it states something of the business that nothing says. A question claims only what it takes for granted: \"How do you order?\" is `no_claim`, " +
  "\"Which of your cakes are free of nuts?\" claims that some are. " +
  REACHES_NO_FURTHER +
  " A sentence that keeps the passage's own limit, and says it of most where the passage does, is `same`. " +
  "`misleads` is true where a customer who trusted the sentence could come, order, pay or eat for something the passages do not promise: what they get, how much of it is theirs, what it costs, when and where they get it, or what is safe for them. " +
  "It is false where they would find things as they were told: true statements joined, or everyday advice added to one. Go by what could really go wrong for them, not by the subject: a right price or opening time misleads nobody. " +
  "Only where an allergy, a diet, health or safety hangs on the difference and you are not sure, it is true.";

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
  /** The free first page's meta description, which `each` reads with its headings. */
  description?: string;
}

/** The sentences the judgement reads: the title, each sentence and table row of the body, and each FAQ answer's, once
 *  each, in order. A line that is only a link claims nothing, and neither does a heading that asks. */
export function pageSentences(a: FitPage): string[] {
  const lines = a.markdown.split("\n");
  const prose = lines.filter((line) => !TABLE_LINE_RE.test(line) && !LINK_LINE_RE.test(line)).join("\n");
  const rows = lines
    .filter((line) => TABLE_LINE_RE.test(line) && !TABLE_RULE_RE.test(line))
    .map((line) => renderOf(line).replace(/\s+/g, " ").trim());
  const faq = (a.faq ?? []).flatMap((entry) => sentencesOf(entry.answer).map((sentence) => sentence.text));
  const all = [...(a.titleOwed === true ? [] : [a.title]), ...sentencesOf(a.description ?? "").map((sentence) => sentence.text), ...sentencesOf(prose).map((sentence) => sentence.text), ...rows, ...faq];
  const asks = new Set(a.description !== undefined ? [] : headingsOf(a.markdown).filter((heading) => /\?\s*$/.test(heading)));
  return [...new Set(all.filter((text) => text !== "" && !asks.has(text)))].slice(0, FIT_CHECK_MAX_SENTENCES);
}

/** The page's sentences that name the business or speak as it: what a judgement with no answer fails, so the fit drop
 *  removes what it would have read before the judgement read the whole page. */
export function brandSentences(a: FitPage & {
  /** The page's language: a sentence in its business's own voice ("we", "our") is read too. */
  language?: Language;
  /** `pack.claims`: a sentence that makes one of their rivals the better pick for a need is an honest concession, not a claim of fit. */
  claims?: readonly MarketFactRead[];
}): string[] {
  const named = (text: string): boolean => namesBrand(text, a);
  const pack = a.language === undefined ? undefined : languagePack(a.language), own = pack?.ownVoice;
  const rivals = (a.claims ?? []).flatMap((claim) => [claim.product, claim.about].flatMap((name) => (name ? [{ domain: URL.canParse(claim.url) && name === claim.product ? hostOf(claim.url) : name.toLowerCase(), name }] : [])));
  // After the concession the business may only be what the rival is compared with; any other claim is still checked.
  const conceded = (text: string, at = pack?.prefersRival.exec(text)?.index ?? 0): boolean =>
    rivalsNamedIn(text.slice(0, at), rivals).length > 0 && ![text.slice(0, at), text.slice(at).replace(/\b(?:than|over)\s+\S+/gi, "")].some((part) => named(part) || own?.test(part) === true);
  return pageSentences({ ...a, faq: [] }).filter((text) => (named(text) || own?.test(text) === true) && !conceded(text));
}

export async function fitCheck(
  c: CostContext,
  a: FitPage & {
    claims?: readonly MarketFactRead[];
    /** The business's own passages the writer was handed, word for word. */
    facts?: readonly string[];
    /** The profile the writer was handed, its knowledge base in it; absent where nothing is known of the business. The
     *  whole of it, or a true sentence built on a word only the writer was given reads as invented. */
    knowledge: PromptProfile | undefined;
    /** `sites.market`: a sentence that places the business in its own market is supported by it. */
    market?: unknown;
    /** Every claim is judged, not only the suspected ones, each by what its passage speaks of (`REACHES_NO_FURTHER`). */
    each?: true;
  }
): Promise<FitVerdict> {
  if (a.knowledge === undefined) return { state: "passed" };
  const sentences = pageSentences(a);
  if (sentences.length === 0) return { state: "passed" };

  // The page each item was read from supports nothing.
  const known = JSON.stringify(a.knowledge, (key, value: unknown) => (key === "from" ? undefined : value));
  // The ceiling is read before the call, never after.
  if (c.capHit()) return { state: "unrun", reason: "cap_hit" };

  const material = {
    business: { name: a.businessName, domain: a.domain },
    knowledge: JSON.parse(known) as unknown,
    // The pack's statements repeat the profile, which is already sent.
    facts: (a.facts ?? []).filter((fact) => !known.includes(JSON.stringify(fact).slice(1, -1))),
    sources: (a.claims ?? []).map((claim) => ({ passage: claim.passage, url: claim.url, ...(claim.product === undefined ? {} : { product: claim.product }), ...(claim.about === undefined ? {} : { about: claim.about }) })),
    market: a.market ?? null,
    sentences: sentences.map((sentence, index) => ({ index, sentence })),
  };
  const verdictOf = (indexes: readonly number[]): FitVerdict => {
    const named = [...new Set(indexes)].map((index) => sentences[index]).filter((sentence): sentence is string => sentence !== undefined);
    return named.length === 0 ? { state: "passed" } : { state: "failed", sentences: named };
  };
  const unrun = (reason: string): FitVerdict => ({ state: "unrun", reason: reason === "not_attempted" ? "cap_hit" : "llm_unavailable" });

  if (a.each === true) {
    const each = await llm(c, { site: "first-page.check", tier: "sonnet", schema: EACH_CLAIM_SCHEMA, input: { task: EACH_CLAIM_TASK, ...material } });
    return each.kind === "unmeasured" ? unrun(each.reason) : verdictOf(each.value.claims.filter(goesTooFar).map((claim) => claim.index));
  }
  const verdict = await llm(c, {
    site: FIT_CHECK_CALL_SITE,
    tier: "haiku",
    schema: FIT_CHECK_SCHEMA,
    input: {
      task:
        "`sentences` are taken from a page written for the business in `business`, in any language. What is known: " +
        "`knowledge`, everything known about that business — what it sells, who it serves, the problems it solves, " +
        "how it differs, its proof, and the words it uses of itself; `facts`, passages read off its own pages; `sources`, passages read off public " +
        "pages, each with its `url` and, where known, the `product` whose own page it is or the product it is `about`; " +
        "`market`, where given, is the market it is in, and placing the business in that market or among its named " +
        "rivals is supported. " +
        UNSUPPORTED_CLAIM +
        " A sentence in the first person speaks as `business`. What it makes, an example of its goods and how it works " +
        "inside are claims of it. Answer only with the JSON object {suspected}: the " +
        "sentences, at most 15, that may make an unsupported claim, each one with a clause saying something is or stays " +
        "safe, harmless or healthy among them, an empty list where there is none. For each, in " +
        "this order: its 0-based `index`; `claims`, what it states, in a few words; `of`, what the claim is of: " +
        "`business`, a `competitor` of it, a `test` said to have happened, a `person`, a `rank`, the `safety` or health effect of something, or `other` for " +
        "anything else, such as an opinion or a recommendation, whatever its reason, advice to the reader, how the " +
        "page chose what it lists, the topic, a place, a tradition or another company; `nearest`, the first ten words of " +
        "the passage of `knowledge`, `facts`, `sources` or `market` closest to it, searched for in all four, or an " +
        "empty string; and `supported`, true where that passage, or several together, say it in other words, in " +
        "another language or in more detail, or it follows from them, and false only where nothing known says it. " +
        "Where you are not sure, `supported` is true.",
      ...material,
    },
  });

  return verdict.kind === "unmeasured" ? unrun(verdict.reason) : verdictOf(verdict.value.suspected.filter((entry) => !entry.supported && entry.of !== "other").map((entry) => entry.index));
}

/** A verdict an earlier read reached, kept only for the sentences today's reading of the page still
 * holds: a sentence dropped since claims nothing. No call is made. */
export function stillAsked(verdict: FitVerdict, page: FitPage): FitVerdict {
  if (verdict.state !== "failed") return verdict;
  const asked = new Set(pageSentences(page)), still = verdict.sentences.filter((s) => asked.has(s));
  const notRun = verdict.notRun === true ? { notRun: true as const } : {};
  return still.length === 0 ? { state: "passed", ...notRun } : { state: "failed", sentences: still, ...notRun };
}
