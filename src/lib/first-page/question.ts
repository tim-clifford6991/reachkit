// Finds the customer question a new page is worth writing for: one that asks for a business like this one, that its own facts
// answer, and that none of its pages is already about. One call reads the site and proposes ten; a second, which sees each
// one's passages and what every page is about, judges them; code keeps those both hold for, or else the one met in part, each on passages found word for word on the site.
import { z } from "zod";
import { FIRST_PAGE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { REACHES_NO_FURTHER } from "@/lib/generate/claims/fit";
import { llm } from "@/lib/llm";
import { isCountry, resolveLocale, type Locale } from "@/lib/locale/locales";
import { measured, type Measured } from "@/lib/measure/measured";
import { aboutPages, fitted, type ReadPage, type SiteRead } from "./read";
import type { FirstPage, FirstPageBusiness } from "./types";

type Judgement = z.infer<typeof JUDGE_SCHEMA>["verdicts"][number];

/** Words of the business, and the page of theirs that holds them. */
export interface Passage {
  url: string;
  words: string;
}

/** A question with what its page is written from. */
interface Candidate {
  question: string;
  title: string;
  passages: Passage[];
}

export interface Chosen extends Candidate {
  /** What a stranger can check of the business, each where it stands; absent on a choice kept before it was read. */
  proof?: Passage[];
  nextQuestions: string[];
  /** What each of `nextQuestions` would be written from; absent on a choice kept before it was. */
  next?: Candidate[];
  laterQuestions: NonNullable<FirstPage["laterQuestions"]>;
  business: FirstPageBusiness;
}

const READ_SCHEMA = z.strictObject({
  business: z.strictObject({
    name: z.string(), category: z.string(), sells: z.array(z.string()), town: z.string().nullable(), country: z.string().nullable(),
    competitors: z.array(z.string()), tone: z.string(),
  }),
  questions: z.array(z.strictObject({ need: z.string(), question: z.string(), title: z.string(), facts: z.array(z.strictObject({ url: z.string(), words: z.string() })) })),
  proof: z.array(z.strictObject({ url: z.string(), words: z.string() })),
});
/** A word, as a yes or no was given for all of them at once; one left out lasts. */
const LASTS = z.preprocess((lasts) => (lasts === "for_a_time" ? lasts : "always"), z.enum(["always", "for_a_time"]));
const JUDGE_SCHEMA = z.strictObject({
  verdicts: z.array(z.strictObject({ index: z.number(), met: z.enum(["fully", "partly", "no"]), best: z.enum(["one_to_choose", "advice", "explanation", "about_this_business"]), page: z.number().nullable(), about: z.string(), is: z.enum(["this_need", "wider", "passing"]), lasts: LASTS, sameAs: z.number().nullable(), whose: z.enum(["business", "other"]), askFirst: z.boolean(), asked: z.enum(["often", "sometimes", "rarely"]), ask: z.string(), title: z.string() })),
});
const nameOf = (index: number): string => `passage_${index + 1}`;
const factOf = (question: number, fact: number): string => `fact_${question + 1}_${fact + 1}`;
/** A field of its own for each passage, so none is counted wrong; one left out is not the business's. */
const whoseOf = (names: readonly string[], other: "other" | "customer") =>
  z.strictObject(Object.fromEntries(names.map((name) => [name, z.preprocess((whose) => (whose === "business" ? whose : other), z.enum(["business", other]))])));
const judgeSchema = (proof: readonly string[], facts: readonly string[]) =>
  JUDGE_SCHEMA.extend({ ...(proof.length === 0 ? {} : { proof: whoseOf(proof, "other") }), ...(facts.length === 0 ? {} : { speaks: whoseOf(facts, "customer") }) });

type Proposed = z.infer<typeof READ_SCHEMA>["questions"][number];
type Read = z.infer<typeof READ_SCHEMA>;

/** What each proposed question came to, for the owner's report. */
export type Verdict = Proposed & { refused: "advice" | "partly" | "not_theirs" | "answered" | "dated" | "unsupported" | "ask_first" | "unjudged" | "repeats" | null; rank: number };

const READ_TASK = [
  "`pages` are the text of one business's website, or, where `told` is true, what its owner says of it. Read them all, then return `business`, `count` `questions` and `proof`.",
  "`business`: `name` as it calls itself; `category`, what it is, in two to five words; `sells`, up to eight things it sells, in its words, the main ones first; `town`, the one town or city it serves, null where it serves several or sells online; `country`, the two-letter code of the country its customers are in, null where nothing says; `competitors`, other businesses or products these pages name as alternatives to it, usually none; `tone`, how the pages speak to a customer, in one plain sentence that says whether they write as \"we\", \"I\" or by name.",
  "Each of `questions` is what one real customer would type to ChatGPT when they want somebody to buy from and do not know this business. They want a name back: a place, a firm, a person or a product. Check each one before you keep it: if a good answer could be given without naming anyone, it asks for advice and is not one. Whether something is worth doing, how to do it, what is a good way to do it, what it should cost and which kind to choose are all advice. This business itself is the name they get: a customer, a partner, a member or an example these pages show is another business, and what is said of it answers nothing here.",
  "`need` comes first: who asks, what they need and what makes theirs different, in at most twelve words. It is a need people go looking for a business over: the job they want done, the meal, the thing or the tool. How a business takes payment, answers messages or keeps its records is never such a need, unless that is what it sells. No page of this website may already be about it. A business writes a page for each thing it sells, so the plain question for a service or a product is nearly always taken. Look instead where no page looks: one kind of customer, an occasion, a time, a size, a diet, something that has gone wrong, or two of its offers wanted together. What a page is about is taken in every place the business serves: another town makes no other need. The facts are there, in the detail of a page about something else, or on two or three pages at once. On a website of one page nothing but that page's own main subject is taken.",
  "`question` says it aloud: one sentence, at most 16 words, one need and one clause, as this customer would say it to a friend, in words that people outside the trade use every day. It asks who, where or which one, so that it plainly wants a name, with the town or area where the business serves one. Never this business's name, never its headings, slogans or its own words for a service, never a keyword phrase with a question word in front, never today, tonight, this week or a season.",
  "`title` is the title of the page that would answer it on this business's own website: what this customer gets and where, by the name of the town or area `question` names and never as \"here\", in the customer's own words for it, at most 60 characters. It is a statement and not a question, does not repeat `question`, never reads as the name of a feature or a department, and holds no price or other figure, no year and no praise. It names the thing or the help itself, as wide as `facts` hold it and no wider, never as work already done and never for whom it was done: \"Wheelchair ramps in Leeds\", not \"Ramps fitted for Leeds customers\".",
  `\`facts\` are two to five passages that answer it, most decisive first, one of them the thing that makes this business an answer: \`words\` copied exactly, character for character, at most 30 words, from the page at \`url\`. Return no question whose need the pages do not meet in so many words: that it might is not enough. ${REACHES_NO_FURTHER}`,
  "`proof` comes last: up to four passages that name something a stranger could check of this business before buying, the strongest first. They are a body, a scheme or a register that has checked it, a certificate or an award, by its name; its reviews, with where they stand or their score; and a customer it names or a job it finished, where that fits one of your `questions`. `url` and `words` are as in `facts`. Its own praise of itself, an award it does not name, a demo and what is said of another business are none. Return it empty where the pages hold none.",
  "Write in the language the pages are in unless `locale` names one. They are all different needs, the one customers most often have first. `taken`, where given, are questions already turned down, each with why: return none of them, nor the same need in other words.",
].join(" ");

const JUDGE_TASK = [
  "`questions` were written as what a customer asks ChatGPT when looking for a business, each with `facts`, the passages of the website of `business` that are to answer it. `pages` say what each page of that website is about. Judge every question by itself and strictly, and return one verdict each, with its `index`.",
  `\`met\`: whether those \`facts\` alone let this business say yes to exactly this question. \`fully\`, where they say so of the very thing asked for; \`partly\`, where they say it only of something wider, of some of it or of something else; \`no\`, where they do not. ${REACHES_NO_FURTHER} Be strictest where a wrong yes could harm the person or cost them money.`,
  "`best`: what the most useful answer to it would be. `one_to_choose`, where it has to name a business, a place, a person or a product and would be no answer without, also where it looks for a product or a firm that can do one particular thing; `advice`, where telling the person what to do, whether to or how would satisfy them; `explanation`, where it asks what something is, how it works or why; `about_this_business`, where only a customer who already knows `business` would ask it.",
  "`page`, `about` and `is` say how near this website already comes to the need. `page`: the `index` of the page in `pages` whose own subject comes nearest to it, wherever the `facts` stand; null where none comes near. `about`: that page's subject, in at most six words. `is`, read off `about` and not off what the page also names: `this_need`, where the page is there for this very need, so that a customer who asked and landed on it would look no further; `wider`, where it is about the service or product in general and the question turns on a detail, a kind of customer or a combination; `passing`, where it is about something else or about many things at once, such as the business as a whole, all it offers, what customers say of it or where it works, however plainly it names the need. A page about a service or a product is `this_need` for a question that asks for just that, also in one of the places the business serves. The home page is so only for a question that asks for this kind of business and nothing more. A page that lists many things, such as a price list, a menu, the services or the towns and areas a business works in, is `passing` for a question about one of them, also for one kind of work in one of those towns: look past it for the page about that thing itself.",
  "`whose`: `business`, where `business` itself is what the person would be sent to; `other`, where it would be somebody its pages only show: one of its customers, partners or members, or an example. What a customer says of `business` is about `business`.",
  "`askFirst`: true where the question turns on an allergy, a diet, health or safety and the honest answer those `facts` allow is only that the person has to ask first; false where they state plainly that it is so.",
  "`lasts`: `for_a_time`, where the question or its `title` is true only for a time, or names a day, a date, a season or an event that passes; `always`, where neither does, as most do not.",
  "`sameAs`: the `index` of an earlier question with the same need in other words, so that one page would answer both; otherwise null.",
  "`asked`: how many of this kind of business's customers have that need.",
  "`ask` and `title`: each empty where a person who knows nothing of the trade would say the question or its title just so, as most are; else that one again in the words they would use, with nothing added to the need or promised beyond `facts`. `ask` stays one short question that wants a name; `title` stays a statement of what that person gets, never of work already done, of at most 60 characters, with no figure, never the question again and never the name of a feature. Where `met` is `partly`, neither is left empty: write the question and the title that those `facts` do answer in full, nearest to the need, so that `business` could say yes to every word. Where they say a part, ask for that part; where they say something wider, ask for that; leave out each detail they do not state, but keep the town or area the question names. Only where nothing is left that a customer would look for a business over, or one of `pages` is there for the one that is, are both empty.",
  "`proof`, where given, are passages of the same website by name, each with the `url` of its page in `pages`. Give each name its own word in `proof`: `business`, where any part of the passage says that `business`, or a person who works for it, was itself checked, certified, given an award, reviewed or hired, also beside what it says of the one who checked. A customer's own words about `business`, its product, its work or the person who did it are a review of `business`, also where the passage names the customer and not `business`; `other`, where it says so only of somebody else, such as a customer, a partner or a member that has a page there, or where that is not plain.",
  "`speaks`, where asked for, says of each passage in `facts`, by its name, whose words they are, whatever else is judged of it. `customer`, where somebody who bought from `business` or used it tells of that, as a review does: they write as the one the work was done for, and often name the person who did it, also where the page sets it among words of the business's own. `business`, for every other passage: what it says of itself, the people who work for it, its terms or a job it shows, also a heading or an entry of a list.",
].join(" ");

export const fold = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();

const WORDS = new Intl.Segmenter(undefined, { granularity: "word" });
/** Whether a passage may begin or end there: not inside a word or a number, nor at the hyphen of a joined word ("non-registered"). */
const isEdge = (text: string, at: number): boolean =>
  (at === 0 || at === text.length || WORDS.segment(text).containing(at)!.index === at) && ![at - 2, at - 1].some((from) => from >= 0 && /^[\p{L}\p{N}][-\u2011][\p{L}\p{N}]/u.test(text.slice(from, from + 3)));

/** The passage as its page writes it, on the page named or, where the address is wrong, the first that has it; `whole`: never as a part of a longer word. */
export function found(passage: Passage, pages: readonly Pick<ReadPage, "url" | "text">[], whole = false): Passage | null {
  const wanted = fold(passage.words);
  if (wanted.length < 3) return null;
  // The page's own characters, so every later check finds the passage as it stands.
  const words = passage.words.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[‘’']/g, "[‘’']").replace(/[“”„"]/g, '[“”„"]').replace(/[–—-]/g, "[–—-]"));
  const exactOn = ({ text }: { text: string }) => (whole ? [...text.matchAll(new RegExp(words.join("\\s+"), "giu"))].find((match) => isEdge(text, match.index) && isEdge(text, match.index + match[0].length)) : new RegExp(words.join("\\s+"), "iu").exec(text))?.[0];
  const has = (page: { text: string }) => fold(page.text).includes(wanted) && (!whole || exactOn(page) !== undefined);
  const page = pages.find((each) => each.url === passage.url && has(each)) ?? pages.find(has);
  if (page === undefined) return null;
  const exact = exactOn(page);
  return exact === undefined ? null : { url: page.url, words: exact };
}

/** Whether a text says anything: quote marks and signs nobody sees are no words. */
const says = (text: string): boolean => /\p{L}/u.test(text);

/** The title is the page's own: one that is the question again, or states a figure, is no title. */
const isTitle = (title: string, question: string): boolean => says(title) && !/\?\s*$|\d/.test(title) && fold(title) !== fold(question);

const wordsOf = (text: string): string[] => text.replace(/[‘’]/g, "'").match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];
const plain = (text: string): string => wordsOf(text).join(" ").toLowerCase();

/** The town as a text names it, "" where it does not: its whole name, or the longest part of it, as far as the pages say it: the rest is a guess. "am", "Bad", "St" or "New" alone name no town. */
function townIn(text: string, town: string, pages: string): string {
  const whole = plain(town), parts = whole.split(" ");
  if (plain(text).includes(whole) && pages.includes(whole)) return whole;
  // A town is a short name: a longer one has no parts.
  if (parts.length > 8) return "";
  const said = wordsOf(text);
  const names = (part: string[]) => part.some((word) => word.length > 3) && said.some((_, at) => {
    const here = said.slice(at, at + part.length);
    return part.every((word, i) => here[i]?.toLowerCase().startsWith(word)) && [here[0]!, here.at(-1)!].every((word) => /^\p{Lu}/u.test(word));
  });
  return parts.flatMap((_, from) => parts.slice(from).map((_, more) => parts.slice(from, from + more + 1))).filter(names).map((part) => part.join(" ")).filter((part) => pages.includes(part)).sort((a, b) => b.length - a.length)[0] ?? "";
}

/** A wording with the town `lost` put back at its end, after the word that `beside`, what else was proposed, most often writes before it ("in Leeds"); a comma where none is usual. */
function withTown(put: string, lost: string, town: string, beside: readonly string[]): string {
  if (plain(put).includes(lost)) return put.trim();
  const length = lost.split(" ").length, times = new Map<string, number>();
  for (const said of beside.map(wordsOf)) said.forEach((word, at) => {
    if (/^\p{Ll}/u.test(word) && said.slice(at + 1, at + 1 + length).join(" ").toLowerCase() === lost) times.set(word, (times.get(word) ?? 0) + 1);
  });
  // One alone may be a verb: "covers Leeds".
  const usual = [...times].filter(([, count]) => count > 1).sort(([, a], [, b]) => b - a)[0]?.[0];
  const [, text, end] = /^(.*?)\s*([?!.]*)$/su.exec(put.trim())!, name = new RegExp(lost.split(" ").join("[^\\p{L}\\p{N}]+"), "iu").exec(town)?.[0] ?? town;
  return `${text}${usual === undefined ? "," : ` ${usual}`} ${name}${end}`;
}

/** Whether a wording is the question as proposed, or that with no more gone from it than its town and the word before. */
const isAgain = (ask: string, proposed: string, lost: string): boolean =>
  [plain(proposed), ...(lost === "" ? [] : ["", "\\S+ "].map((before) => plain(proposed).replace(new RegExp(`(?:^| )${before}${lost}(?= |$)`, "u"), "").trim()))].includes(plain(ask));

/** The question and title in a customer's words, as the judgement put them; a wording that lost the town is not taken, or ChatGPT answers for another one.
 *  Where the facts meet the need only partly, nothing but the judgement's words keeps to them: the town goes back into those. */
function worded(q: Proposed, verdict: Judgement | undefined, town: string, pages: string, beside: readonly string[]): Proposed {
  if (verdict?.met === "partly") {
    const lost = townIn(q.question, town, pages), question = withTown(verdict.ask, lost, town, beside);
    return !says(verdict.ask) || isAgain(verdict.ask, q.question, lost) || !isTitle(verdict.title, question) ? q : { ...q, question, title: withTown(verdict.title, townIn(q.title, town, pages), town, beside) };
  }
  const taken = (put: string, was: string) => (says(put) && plain(put).includes(townIn(was, town, pages)) ? put.trim() : was);
  const question = taken(verdict?.ask ?? "", q.question), put = verdict?.title ?? "";
  const title = [taken(put, q.title), put, q.title].find((each) => isTitle(each, question)) ?? q.title;
  return { ...q, question, title };
}

/** Only a page there for the very need is repeated by another: one that names it beside other things leaves it open. */
const repeatsPage = (verdict: Judgement): boolean => verdict.page !== null && verdict.is === "this_need";

/** Why a question is not one to write, or `null`. */
function refusal(q: Proposed, proposed: string, verdict: Judgement | undefined, passages: readonly Passage[]): Pick<Verdict, "refused"> {
  if (verdict === undefined) return { refused: "unjudged" };
  if (verdict.best !== "one_to_choose") return { refused: "advice" };
  if (verdict.whose !== "business") return { refused: "not_theirs" };
  if (repeatsPage(verdict)) return { refused: "answered" };
  if (verdict.lasts === "for_a_time") return { refused: "dated" };
  if (verdict.met === "no" || passages.length === 0 || !isTitle(q.title, q.question)) return { refused: "unsupported" };
  // Its page could only say to ask, so it would be stopped.
  if (verdict.askFirst) return { refused: "ask_first" };
  // As first asked it promises more than the facts say: only a wording of the judgement's own keeps to them.
  if (verdict.met === "partly") return { refused: fold(q.question) !== fold(proposed) ? "partly" : "unsupported" };
  return { refused: null };
}

const OFTEN = { often: 2, sometimes: 1, rarely: 0 } as const;

/** Judges what was proposed; `customers`: the questions that rest on nothing but a customer's words, which tell of one job and not of what the business does. Best first: how many customers have the need, then how far the nearest page is from it, then the order proposed. `town` is the one the business serves. */
export function judged(proposed: readonly Proposed[], verdicts: readonly Judgement[], pages: readonly ReadPage[], town: string | null = null, customers: ReadonlySet<number> = new Set()): Verdict[] {
  const of = new Map(verdicts.map((verdict) => [verdict.index, verdict]));
  const rank = (i: number) => 2 * OFTEN[of.get(i)?.asked ?? "rarely"] - (of.get(i)?.page != null && of.get(i)?.is === "wider" ? 1 : 0);
  const order = proposed.map((_, i) => i).sort((a, b) => rank(b) - rank(a) || a - b);
  const kept = new Set<number>(), text = plain(pages.map((page) => page.text).join("\n")), beside = proposed.flatMap((each) => [each.question, each.title]);
  return order.map((i) => {
    const verdict = of.get(i), q = worded(proposed[i]!, verdict, town ?? "", text, beside);
    const facts = q.facts.flatMap((fact) => found(fact, pages) ?? []);
    // A question never asked is none, whatever its judgement made of it.
    const why = says(proposed[i]!.question) ? refusal(q, proposed[i]!.question, verdict, customers.has(i) ? [] : facts) : { refused: "unsupported" as const };
    // Two questions one page would answer are one, whichever of them was kept first.
    const twin = [...kept].some((other) => verdict?.sameAs === other || of.get(other)?.sameAs === i);
    if (why.refused === null && !twin) kept.add(i);
    return { ...q, facts, rank: rank(i), ...why, ...(why.refused === null && twin ? { refused: "repeats" as const } : {}) };
  });
}

/** The choice with one of its next questions in the best one's place. */
export function withPick(chosen: Chosen, pick: Candidate): Chosen {
  const { question, title, passages } = chosen;
  const next = [{ question, title, passages }, ...(chosen.next ?? []).filter((each) => each !== pick)];
  return { ...chosen, ...pick, next, nextQuestions: next.map((each) => each.question) };
}

const candidateOf = (each: Verdict): Candidate => ({ question: each.question.trim(), title: each.title.trim(), passages: each.facts });

const WHY: Readonly<Record<NonNullable<Verdict["refused"]>, string>> = {
  advice: "asks for advice, not for a business", not_theirs: "about another business its pages show", partly: "the pages say only a part of it, or something wider", ask_first: "the pages only let it say to ask first", answered: "a page of the website is about it", dated: "true only for a time",
  unsupported: "the pages do not say so of the very thing asked for", unjudged: "not judged", repeats: "the same need as another",
};

/** The site read and its questions judged, once more where nothing was left to write. `null` where no question is even partly met. A visitor's
 *  own words are read once and for fewer questions, and judged against the pages their website has. */
export async function chooseQuestion(c: CostContext, site: SiteRead): Promise<Measured<{ chosen: Chosen | null; verdicts: Verdict[] }>> {
  const about = site.told ? (site.has ?? []) : aboutPages(site);
  const propose = (taken: readonly Verdict[]) =>
    llm(c, {
      site: "first-page.read", tier: "sonnet", schema: READ_SCHEMA, locale: site.locale,
      input: { task: READ_TASK, count: site.told ? FIRST_PAGE.toldQuestions : FIRST_PAGE.questions, ...(site.told ? { told: true } : {}), domain: site.domain, pages: (taken.length === 0 ? site.pages : fitted(site.pages, FIRST_PAGE.againChars)).map(({ url, title, text }) => ({ url, title, text })), ...(taken.length === 0 ? {} : { taken: taken.map((each) => ({ question: each.question, why: WHY[each.refused!] })) }) },
    });
  const judge = async (read: Read): Promise<Measured<{ verdicts: Verdict[]; proof: Passage[] }>> => {
    const proof = proofOf(site, read.proof), facts = read.questions.map((question, q) => question.facts.flatMap((fact) => found(fact, site.pages)?.words ?? []).map((words, i) => [factOf(q, i), words] as const));
    const verdicts = await llm(c, {
      site: "first-page.judge", tier: "sonnet", schema: judgeSchema(proof.map((_, i) => nameOf(i)), site.told ? [] : facts.flat().map(([name]) => name)) as z.ZodType<z.infer<typeof JUDGE_SCHEMA> & { proof?: Record<string, string>; speaks?: Record<string, string> }>, locale: site.locale,
      input: { task: JUDGE_TASK, business: { name: read.business.name, category: read.business.category, town: read.business.town }, pages: about.map((page, index) => ({ index, ...page })), questions: read.questions.map(({ question, title }, index) => ({ index, question, title, facts: Object.fromEntries(facts[index]!) })), ...(proof.length === 0 ? {} : { proof: Object.fromEntries(proof.map((passage, i) => [nameOf(i), passage])) }) },
    });
    if (verdicts.kind === "unmeasured") return verdicts;
    // What its owner typed is the business's own.
    const { speaks } = verdicts.value, customers = new Set(facts.flatMap((each, i) => (speaks !== undefined && each.every(([name]) => speaks[name] === "customer") ? [i] : [])));
    return { ...verdicts, value: {
      verdicts: judged(read.questions, verdicts.value.verdicts, site.pages, read.business.town, customers),
      // What is said of another business proves nothing of this one, nor does what was not judged.
      proof: proof.filter((_, i) => verdicts.value.proof?.[nameOf(i)] === "business"),
    } };
  };

  const first = await propose([]);
  if (first.kind === "unmeasured") return first;
  const one = await judge(first.value);
  if (one.kind === "unmeasured") return one;
  let { verdicts, proof } = one.value;
  // Nothing open: asked again, told what was turned down and why.
  if (site.told !== true && !verdicts.some((each) => each.refused === null)) {
    const again = await propose(verdicts);
    const two = again.kind === "unmeasured" ? again : await judge(again.value);
    if (two.kind === "unmeasured") return two;
    verdicts = [...two.value.verdicts, ...verdicts];
    proof = distinct([...two.value.proof, ...proof]);
  }
  const open = verdicts.filter((each) => each.refused === null);
  // A website with real facts gets its page: with none fully met, the best of both rounds that its facts meet in part, cut to what they say.
  const best = open[0] ?? verdicts.filter((each) => each.refused === "partly").sort((a, b) => b.rank - a.rank)[0];
  return measured({
    verdicts,
    chosen: best === undefined ? null : { ...candidateOf(best), proof, nextQuestions: open.slice(1, 3).map((each) => each.question.trim()), next: open.slice(1, 3).map(candidateOf), laterQuestions: open.slice(3).map((each) => ({ question: each.question.trim(), words: each.facts[0]!.words, url: site.told ? null : each.facts[0]!.url })), business: businessOf(site, first.value.business) },
  }, new Date());
}

const said = (items: readonly string[], most: number): string[] => [...new Set(items.map((item) => item.trim()).filter((item) => item !== ""))].slice(0, most);

/** The first four, each once. */
const distinct = (held: readonly Passage[]): Passage[] => held.filter((passage, i) => held.findIndex((other) => fold(other.words) === fold(passage.words)) === i).slice(0, 4);

/** Each as its page writes it. The visitor's own words stand on no page a reader could check. */
const proofOf = (site: SiteRead, read: Read["proof"]): Passage[] => (site.told ? [] : distinct(read.flatMap((passage) => found(passage, site.pages, true) ?? [])));

function businessOf(site: SiteRead, read: Read["business"]): FirstPageBusiness {
  const code = read.country?.trim().toUpperCase() ?? null;
  const { country, language } = localeOfRead(site, code);
  const text = fold(site.pages.map((page) => page.text).join("\n"));
  // A name or a town the pages do not say is the model's guess.
  const stated = (word: string | null): string | null => (word !== null && word.trim() !== "" && text.includes(fold(word)) ? word.trim() : null);
  return {
    name: stated(read.name) ?? site.name ?? site.domain, domain: site.domain, country, language, town: stated(read.town),
    category: read.category.trim(), sells: said(read.sells, 8), competitors: said(read.competitors, 5).filter((name) => stated(name) !== null), tone: read.tone.trim() || null,
  };
}

function localeOfRead(site: SiteRead, code: string | null): Locale {
  return site.countryRead || !isCountry(code) ? site.locale : resolveLocale({ country: code, language: site.locale.language }).locale;
}
