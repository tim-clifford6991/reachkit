// SPEC §0 *Stop: unsupported* — the one judgement of what a page states that nothing known supports, in any language.
//
// **What is asked, and of what.** The page's sentences — its title (unless the title rule makes it name the business),
// description, body, short answer, table rows and FAQ answers, never the code-built Sources list — are sent, numbered,
// beside the knowledge base, the pack's own passages and its market claims. The answer names those that claim of the
// business, a rival, a test, a person, a rank or safety what none of them supports, or more than the passage they stand
// on says, each with the sentence that keeps to it. Code puts that one in its place, or leaves the sentence out
// (`../pipeline/repair.ts`); only an invented claim on a list page (`holds`) can stop a page.
//
// **A check that cannot decide does not fail a page.** No knowledge base, or no sentence, passes at no cost. A model
// that did not answer and the spend ceiling both resolve to `unrun`, which the battery reads on a list page as failed on
// every business sentence (`brandSentences`, `../rules/index.ts`), so the fit drop removes them, and on any other as a
// check that did not run.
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
import { headingsOf, renderOf, sentencesOf, sourceBlocksOf } from "../rules/text";
import type { PromptProfile } from "../voice/profile-block";

/** `notRun`: the judgement never answered, and code's reading of the business's own sentences stands in for it. `unanswered`: on
 *  the free first page, what was refused is the answer to its question, so no sentence left out mends the page; no `sentences` where it has none. */
export type FitVerdict =
  | { state: "passed"; notRun?: true; instead?: Instead }
  /** The page's own sentences, as written. */
  | { state: "failed"; sentences: string[]; notRun?: true; unanswered?: true; instead?: Instead }
  | { state: "unrun"; reason: "llm_unavailable" | "cap_hit" };

/** Each sentence of the page that says more than is known, by its words, with the one to stand in its place, or empty where
 *  nothing true is left of it. */
export type Instead = Readonly<Record<string, string>>;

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

/** Every claim is held to what its passage speaks of. The writer is told the same words, so what is written and what is
 *  checked cannot drift. */
export const REACHES_NO_FURTHER =
  "What is known of most things, of some, of a kind or of another thing is not known of one thing: that a dish is on a menu " +
  "most of which can be made without nuts does not say that this dish can. The same holds for a condition, a place, a time or " +
  "an option the passage names and the sentence leaves out.";

/** The limits a sentence loses on its way from its passage, on every page but the free first one, whose words are its own. */
export const KEEPS_ITS_LIMIT =
  "So does a limit: \"from\" or \"up to\" a figure is not that figure, the most common price is not what everyone charges, a " +
  "deposit given back is not all the money back, what comes on a condition or until a day does not simply come, and the " +
  "cheapest of those compared is not the cheapest there is. What a business works on is not a result it promises, and a page " +
  "that does not mention a thing does not say it is missing.";

/** `states` and `about` come before `basis`: set side by side, the thing claimed and the thing known of are seen to differ. How far
 *  a claim reaches and whether it could cost its reader are two answers: a true, harmless line may well join two passages. The cost
 *  is named, for one that has to be is not said of a harmless line. */
const HELD = {
  states: z.string(),
  about: z.string(),
  basis: z.enum(["no_claim", "same", "wider", "none"]),
  misled: z.enum(["nothing", "what_they_get", "price", "guarantee", "time_or_place", "safety"]),
};
/** The most sentences a page's judgement names, the costliest first: what its answer has room for (`generate.fit_check`). */
const FURTHER_MAX = 10;
const FURTHER_SCHEMA = z.strictObject({ further: z.array(z.strictObject({ index: z.number().int(), ...HELD, of: z.enum(CLAIM_OF), instead: z.string() })) });
/** An answer that leaves one of the `count` sentences out has not judged the page, and is asked for again. */
const eachClaimOf = (count: number) =>
  z
    .strictObject({ whole: z.strictObject(HELD), claims: z.array(z.strictObject({ index: z.number().int(), ...HELD })) })
    .refine((verdict) => new Set(verdict.claims.map((claim) => claim.index).filter((index) => index >= 0 && index < count)).size === count, { path: ["claims"] });

/** What the page may not say: what nothing says of the business, and whatever its reader could come to harm by. */
const goesTooFar = (claim: { basis: string; misled: string }): boolean => claim.basis === "none" || claim.misled !== "nothing";
/** What the site says of that very thing misleads nobody on what they get, where or when: outside the short answer that is let stand. */
const saysTheSame = (claim: { basis: string; misled: string }): boolean => claim.basis === "same" && (claim.misled === "what_they_get" || claim.misled === "time_or_place");

const EACH_CLAIM_TASK =
  "A customer asked `question`, and a business puts a page on its own website to answer it, in any language: `title`, then `answer`, then the rest. `sentences` are all of its sentences, each with what it stands `under`, a heading of the page or the question itself; one in the first person speaks as `business`. " +
  "`knowledge`, `facts` and `market` are everything known about it, and `sources` what public pages say. Judge the page as that customer reads it. " +
  "`whole` comes first: `question`, `title` and `answer` read together as the one thing this customer now believes. `claims` follows: every sentence, none left out, one at a time and in order, by its 0-based `index`, read where it stands. " +
  "Each has `states`, the claim that goes furthest, in a few words that name the thing it is made of, or empty where there is none. Say there what the customer understands, never \"one\", \"it\", \"both\" or \"these\": such a word means what stands above it. " +
  "Asked where to find a cake without nuts, \"You can get one in our shop\" states that the shop has a cake without nuts, and under \"Which of your cakes are free of nuts?\" a line that only names the lemon cake states that the lemon cake is. A limit the page sets beside a claim holds for it. " +
  "`about` is what the passage closest to that claim says and of what, in at most ten of its own words, or empty. " +
  "`basis` is `no_claim`, where nothing is stated of the business that could be true or false: it asks, invites, tells the reader what to do, or speaks of this page itself; " +
  "`same`, where that passage, or several read together, say it of that very thing, in other words, another language or more detail; `wider`, where they say it only of something " +
  "wider, of some of it or of something else; `none`, where something is stated of the business that nothing says. A question claims what it takes for granted: \"How do you order?\" is `no_claim`, " +
  "\"Which of your cakes are free of nuts?\" claims that some are. " +
  REACHES_NO_FURTHER +
  " What keeps the passage's own limit, and says it of most where the passage does, is `same`. " +
  "`misled` names what a customer who trusted it would wrongly come, order, pay or eat for, because the passages do not promise it: `what_they_get`, or how much of it is theirs; `price`; `guarantee`; `time_or_place`; or `safety`, what is safe for them. " +
  "It is `nothing` where they would find things as they were told, as they do by nearly every sentence: whatever is `no_claim` or `same`, true statements joined, everyday advice added to one, a right price or opening time. Go by what would go wrong for them, not by the subject. " +
  "Only where an allergy, a diet, health or safety hangs on the difference and you are not sure, it is `safety`.";

/** The short answer's sentences and table rows, split as the page's own are, however many lines they stand on; none where it holds no word. */
export function answerOf(markdown: string): string[] {
  const [, from = ""] = markdown.split(/^:::answer[ \t]*$/m, 2);
  const said = sourceBlocksOf(from.split(/^:::[ \t]*$/m, 1)[0]!).flatMap(({ raw }) => [...sentencesOf(TABLE_LINE_RE.test(raw.split("\n")[0]!) ? raw.split("\n").filter((line) => !TABLE_LINE_RE.test(line)).join("\n") : raw).map(({ text }) => text), ...rowsOf(raw)]).filter((text) => text !== "");
  return said.some((text) => /\p{L}/u.test(text)) ? said : [];
}

/** The page as its reader meets it: each sentence with the heading it stands under, or before any the question the page answers. */
function placedSentences(a: FitPage, question: string): { under: string; sentence: string }[] {
  const body: { under: string; sentence: string }[] = [];
  let above = question;
  for (const block of sourceBlocksOf(a.markdown)) {
    const heading = /^#{1,6}\s/.test(block.raw);
    if (!TABLE_LINE_RE.test(block.raw.split("\n")[0]!)) for (const { text } of sentencesOf(block.raw)) if (text !== "") body.push({ under: heading ? question : above, sentence: text });
    if (heading) above = renderOf(block.raw).replace(/\s+/g, " ").trim();
  }
  const held = new Set(body.map(({ sentence }) => sentence));
  const all = [...pageSentences(a).filter((sentence) => !held.has(sentence)).map((sentence) => ({ under: question, sentence })), ...body];
  return all.filter((each, at) => all.findIndex((other) => other.sentence === each.sentence && other.under === each.under) === at);
}

const TABLE_LINE_RE = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE_RE = /^[ \t|:-]+$/;
/** A table's rows as the judgement reads them: each a line, without the one that rules it. */
const rowsOf = (markdown: string): string[] => markdown.split("\n").filter((line) => TABLE_LINE_RE.test(line) && !TABLE_RULE_RE.test(line)).map((line) => renderOf(line).replace(/\s+/g, " ").trim());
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
  /** The free first page's meta description, which is judged with its headings and the lines that are only a link. */
  description?: string;
  /** Any other page's meta description. */
  meta?: string;
}

/** The sentences the judgement reads: the title, each sentence and table row of the body, and each FAQ answer's, once
 *  each, in order. A line that is only a link claims nothing, and neither does a heading that asks. */
export function pageSentences(a: FitPage): string[] {
  const lines = a.markdown.split("\n");
  const prose = lines.filter((line) => !TABLE_LINE_RE.test(line) && (a.description !== undefined || !LINK_LINE_RE.test(line))).join("\n");
  const rows = rowsOf(a.markdown);
  const faq = (a.faq ?? []).flatMap((entry) => sentencesOf(entry.answer).map((sentence) => sentence.text));
  const all = [...(a.titleOwed === true ? [] : [a.title]), ...sentencesOf(a.description ?? a.meta ?? "").map((sentence) => sentence.text), ...sentencesOf(prose).map((sentence) => sentence.text), ...rows, ...faq];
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
    language?: Language;
    /** A list page, which an invented claim no repair takes off it stops. On any other page a named sentence stops nothing. */
    holds?: boolean;
    /** The question the free first page answers. Every claim of it is judged, not only the suspected ones, as one who asked it reads it. */
    question?: string;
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
  const unrun = (reason: string): FitVerdict => ({ state: "unrun", reason: reason === "not_attempted" ? "cap_hit" : "llm_unavailable" });

  if (a.question !== undefined) {
    const { question, title } = a, answer = answerOf(a.markdown), placed = placedSentences(a, question);
    // A page with no answer to its question is no page, and nothing is asked of it.
    // Nor is one whose answer is a note the writer left about what it was given.
    const notes = languagePack(a.language ?? "en").writerNotes, noted = answer.filter((sentence) => notes?.test(sentence) === true);
    if (answer.length === 0 || noted.length > 0) return { state: "failed", sentences: noted, unanswered: true };
    const input = { task: EACH_CLAIM_TASK, ...material, question, title, answer: answer.join(" "), sentences: placed.map((each, index) => ({ index, ...each })) };
    const each = await llm(c, { site: "first-page.check", tier: "sonnet", schema: eachClaimOf(placed.length), input });
    if (each.kind === "unmeasured") return unrun(each.reason);
    const refused = new Set(each.value.claims.filter(goesTooFar).flatMap((claim) => {
      const sentence = placed[claim.index]?.sentence;
      return sentence === undefined || (saysTheSame(claim) && !answer.join(" ").includes(sentence)) ? [] : sentence;
    }));
    // The short answer is one claim with the question: where that goes too far, or any of its sentences does, all of it is named.
    const unanswered = goesTooFar(each.value.whole) || answer.some((sentence) => refused.has(sentence));
    if (unanswered) return { state: "failed", sentences: [...new Set([...answer, ...refused])], unanswered };
    return refused.size === 0 ? { state: "passed" } : { state: "failed", sentences: [...refused] };
  }
  const verdict = await llm(c, {
    site: FIT_CHECK_CALL_SITE,
    tier: "sonnet",
    schema: FURTHER_SCHEMA,
    input: {
      task:
        "`sentences` are taken from a page written for the business in `business`, in any language and in the page's order. What is known: " +
        "`knowledge`, everything known about that business — what it sells, who it serves, the problems it solves, " +
        "how it differs, its proof, and the words it uses of itself; `facts`, passages read off its own pages; `sources`, passages read off public " +
        "pages, each with its `url` and, where known, the `product` whose own page it is or the product it is `about`; " +
        "`market`, where given, is the market it is in, and placing the business in that market or among its named " +
        "rivals is supported. " +
        UNSUPPORTED_CLAIM +
        " A sentence in the first person speaks as `business`. What it makes, an example of its goods and how it works " +
        "inside are claims of it. A sentence may also say more than the passage it stands on. " +
        REACHES_NO_FURTHER +
        " " +
        KEEPS_ITS_LIMIT +
        " Hold every sentence, those with a price, an amount, a promise, a comparison or a word on safety or health above all, to what is known, and read " +
        "it as a customer who acts on it. A limit the sentence keeps in other words, or that the one beside it states, is kept. Answer only with the JSON object {further}: the " +
        `sentences, at most ${FURTHER_MAX} and the costliest for the reader first, that make an unsupported claim or say more than their passage, and an ` +
        "empty list where there is none. For each, in this order: its 0-based `index`; `states`, the claim that goes too far, in a few words that name the thing it is made of; " +
        "`about`, what the passage closest to it says and of what, searched for in `knowledge`, `facts`, `sources` and `market`, in at most ten of its own words, or empty; " +
        "`basis`: `same` where that passage, or several read together, say it of that very thing, in other words, another language or more detail; `wider` where they say it only " +
        "with a limit the sentence drops, or of something wider, of some of it or of something else; `none` where nothing known says it; `no_claim` where nothing is stated that could be true or false; " +
        "`misled`, what a reader who trusted it would wrongly come, order, pay or choose for: `what_they_get`, or how much of it is theirs; `price`; `guarantee`, a result or money back; " +
        "`time_or_place`; `safety`; or `nothing` where they would find things as they were told, as with a right price rounded in words, true statements joined or everyday advice. Where safety or health hangs on it and you are not sure, it is `safety`; " +
        "`of`, what the claim is of: `business`, a `competitor` of it, a `test` said to have happened, a `person`, a `rank`, the `safety` or health effect of something, or `other` for " +
        "anything else, such as an opinion or a recommendation, whatever its reason, advice to the reader, how the " +
        "page chose what it lists, the topic, a place, a tradition or another company; and `instead`, the sentence as it should stand: in its own language and voice, as few words changed as " +
        "will do, saying no more than the passage does and nothing the sentence did not speak of, with every figure, name and condition as the passage gives it, or empty where nothing true is left of it.",
      ...material,
    },
  });
  if (verdict.kind === "unmeasured") return unrun(verdict.reason);
  const further = verdict.value.further.filter((claim) => sentences[claim.index] !== undefined && claim.of !== "other" && (claim.basis === "none" || (claim.basis === "wider" && claim.misled !== "nothing")));
  if (further.length === 0) return { state: "passed" };
  const instead = Object.fromEntries(further.map((claim) => [sentences[claim.index]!, claim.instead.replace(/\s+/g, " ").trim()]));
  const invented = a.holds === true ? [...new Set(further.filter((claim) => claim.basis === "none").map((claim) => sentences[claim.index]!))] : [];
  return invented.length === 0 ? { state: "passed", instead } : { state: "failed", sentences: invented, instead };
}

/** A verdict an earlier read reached, kept only for the sentences today's reading of the page still
 * holds: a sentence dropped since claims nothing. No call is made. */
export function stillAsked(verdict: FitVerdict, page: FitPage): FitVerdict {
  if (verdict.state !== "failed") return verdict;
  const asked = new Set(pageSentences(page)), still = verdict.sentences.filter((s) => asked.has(s));
  const kept = { ...(verdict.notRun === true ? { notRun: true as const } : {}), ...(verdict.instead === undefined ? {} : { instead: verdict.instead }) };
  return still.length === 0 ? { state: "passed", ...kept } : { state: "failed", sentences: still, ...kept };
}
