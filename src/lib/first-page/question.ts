// Finds the customer question a new page is worth writing for: one that asks for a business like this one, that its own facts
// answer, and that none of its pages is already about. One call reads the site and proposes eight; a second, which sees only
// what each page is about, judges them; code keeps those both hold for, each on passages found word for word on the site.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { isCountry, resolveLocale, type Locale } from "@/lib/locale/locales";
import { measured, type Measured } from "@/lib/measure/measured";
import type { ReadPage, SiteRead } from "./read";
import type { FirstPageBusiness } from "./types";

/** Words of the business, and the page of theirs that holds them. */
export interface Passage {
  url: string;
  words: string;
}

export interface Chosen {
  question: string;
  title: string;
  passages: Passage[];
  nextQuestions: string[];
  business: FirstPageBusiness;
}

const READ_SCHEMA = z.strictObject({
  business: z.strictObject({
    name: z.string(), category: z.string(), sells: z.array(z.string()), town: z.string().nullable(), country: z.string().nullable(),
    competitors: z.array(z.string()), tone: z.string(),
  }),
  questions: z.array(z.strictObject({ need: z.string(), question: z.string(), title: z.string(), facts: z.array(z.strictObject({ url: z.string(), words: z.string() })) })),
});
const JUDGE_SCHEMA = z.strictObject({
  verdicts: z.array(z.strictObject({ index: z.number(), best: z.enum(["one_to_choose", "advice", "explanation", "about_this_business"]), page: z.string().nullable(), lasts: z.boolean(), sameAs: z.number().nullable(), asked: z.enum(["often", "sometimes", "rarely"]) })),
});

type Proposed = z.infer<typeof READ_SCHEMA>["questions"][number];
type Read = z.infer<typeof READ_SCHEMA>;

/** What each proposed question came to, for the owner's report. */
export type Verdict = Proposed & { refused: "advice" | "answered" | "dated" | "unsupported" | "unjudged" | "repeats" | null; by?: string };

const READ_TASK = [
  "`pages` are the text of one business's website, or, where `told` is true, what its owner says of it. Read them all, then return `business` and eight `questions`.",
  "`business`: `name` as it calls itself; `category`, what it is, in two to five words; `sells`, up to eight things it sells, in its words, the main ones first; `town`, the one town or city it serves, null where it serves several or sells online; `country`, the two-letter code of the country its customers are in, null where nothing says; `competitors`, other businesses or products these pages name as alternatives to it, usually none; `tone`, how the pages speak to a customer, in one plain sentence that says whether they write as \"we\", \"I\" or by name.",
  "Each of `questions` is what one real customer would type to ChatGPT when they want somebody to buy from and do not know this business. They want a name back: a place, a firm, a person or a product. Check each one before you keep it: if a good answer could be given without naming anyone, it asks for advice and is not one. Whether something is worth doing, how to do it, what is a good way to do it, what it should cost and which kind to choose are all advice.",
  "`need` comes first: who asks, what they need and what makes theirs different, in a few words. No page of this website may already be about that need. A business writes a page for each thing it sells, so the plain question for a service or a product is nearly always taken. Look instead where no page looks: one kind of customer, an occasion, a place it serves, a time, a size, a diet, a way to pay or book, something that has gone wrong, or two of its offers wanted together. The facts are there, in the detail of a page about something else, or on two or three pages at once. On a website of one page nothing but that page's own main subject is taken.",
  "`question` says it aloud: one sentence, at most 16 words, everyday words, one need and one clause, with the town or area where the business serves one. Never this business's name, never its headings or slogans, never a keyword phrase with a question word in front, never today, tonight, this week or a season.",
  "`title` is the title of the page that would answer it on this business's own website: what it offers for that need and where, at most 60 characters. It is a statement and not a question, does not repeat `question`, and holds no price or other figure, no year and no praise.",
  "`facts` are two to six passages that answer it, most decisive first, one of them the thing that makes this business an answer: `words` copied exactly, character for character, at most 30 words, from the page at `url`. Return no question whose need the pages do not meet in so many words: that it might is not enough.",
  "Write in the language the pages are in unless `locale` names one. The eight are eight different needs, the one customers most often have first. `taken`, where given, are questions already turned down, each with why: return none of them, nor the same need in other words.",
].join(" ");

const JUDGE_TASK = [
  "`questions` were written as what a customer asks ChatGPT when looking for a business. `pages` say what each page of the website of `business` is about. Judge every question by itself and strictly, and return one verdict each, with its `index`.",
  "`best`: what the most useful answer to it would be. `one_to_choose`, where it has to name a business, a place, a person or a product and would be no answer without; `advice`, where telling the person what to do, whether to or how would satisfy them; `explanation`, where it asks what something is or why; `about_this_business`, where only a customer who already knows `business` would ask it.",
  "`page`: the `url` of the page that is already about this very need, so that a customer who asked it and landed there would call it the answer; otherwise null. A page about the service or product in general is about a question that asks for just that. It is not about one that turns on a detail, a kind of customer or a combination the page only mentions. A home page, a price list or a menu is about none of the things it lists.",
  "`lasts`: false where the question or its `title` is true only for a time, or names a day, a date, a season or an event that passes.",
  "`sameAs`: the `index` of an earlier question with the same need in other words, so that one page would answer both; otherwise null.",
  "`asked`: how many of this kind of business's customers have that need.",
].join(" ");

export const fold = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();

/** The passage as its page writes it, on the page named or, where the address is wrong, the first that has it. */
export function found(passage: Passage, pages: readonly ReadPage[]): Passage | null {
  const wanted = fold(passage.words);
  if (wanted.length < 3) return null;
  const has = (page: ReadPage) => fold(page.text).includes(wanted);
  const page = pages.find((each) => each.url === passage.url && has(each)) ?? pages.find(has);
  if (page === undefined) return null;
  // The page's own characters, so every later check finds the passage as it stands.
  const words = passage.words.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[‘’']/g, "[‘’']").replace(/[“”„"]/g, '[“”„"]').replace(/[–—-]/g, "[–—-]"));
  const exact = new RegExp(words.join("\\s+"), "iu").exec(page.text)?.[0];
  return exact === undefined ? null : { url: page.url, words: exact };
}

/** Why a question is not one to write, or `null`. */
function refusal(q: Proposed, verdict: z.infer<typeof JUDGE_SCHEMA>["verdicts"][number] | undefined, passages: readonly Passage[]): Pick<Verdict, "refused" | "by"> {
  if (verdict === undefined) return { refused: "unjudged" };
  if (verdict.best !== "one_to_choose") return { refused: "advice" };
  if (verdict.page !== null) return { refused: "answered", by: verdict.page };
  if (!verdict.lasts) return { refused: "dated" };
  // The title is the page's own: one that is the question again, or states a figure, is no title.
  if (passages.length === 0 || fold(q.title) === "" || /\?\s*$|\d/.test(q.title) || fold(q.title) === fold(q.question)) return { refused: "unsupported" };
  return { refused: null };
}

const OFTEN = { often: 2, sometimes: 1, rarely: 0 } as const;

/** Judges what was proposed, best first: how many customers have the need, then the order proposed. */
export function judged(proposed: readonly Proposed[], verdicts: z.infer<typeof JUDGE_SCHEMA>["verdicts"], pages: readonly ReadPage[]): Verdict[] {
  const of = new Map(verdicts.map((verdict) => [verdict.index, verdict]));
  const rank = (i: number) => OFTEN[of.get(i)?.asked ?? "rarely"];
  const order = proposed.map((_, i) => i).sort((a, b) => rank(b) - rank(a) || a - b);
  const kept = new Set<number>();
  return order.map((i) => {
    const q = proposed[i]!, verdict = of.get(i);
    const facts = q.facts.flatMap((fact) => found(fact, pages) ?? []);
    const why = refusal(q, verdict, facts);
    // Two questions one page would answer are one, whichever of them was kept first.
    const twin = [...kept].some((other) => verdict?.sameAs === other || of.get(other)?.sameAs === i);
    if (why.refused === null && !twin) kept.add(i);
    return { ...q, facts, ...why, ...(why.refused === null && twin ? { refused: "repeats" as const } : {}) };
  });
}

const WHY: Readonly<Record<NonNullable<Verdict["refused"]>, string>> = {
  advice: "asks for advice, not for a business", answered: "a page of the website is about it", dated: "true only for a time",
  unsupported: "its facts are not on the pages in those words", unjudged: "not judged", repeats: "the same need as another",
};

/** The site read and its questions judged, once more where nothing was left to write. `null` where no question is open. */
export async function chooseQuestion(c: CostContext, site: SiteRead): Promise<Measured<{ chosen: Chosen | null; verdicts: Verdict[] }>> {
  const about = site.pages.map((page) => ({ url: page.url, title: page.title, h1: page.h1, opens: page.text.slice(0, 300) }));
  const propose = (taken: readonly Verdict[]) =>
    llm(c, {
      site: "first-page.read", tier: "sonnet", schema: READ_SCHEMA, locale: site.locale,
      input: { task: READ_TASK, ...(site.told ? { told: true } : {}), domain: site.domain, pages: site.pages.map(({ url, title, text }) => ({ url, title, text })), ...(taken.length === 0 ? {} : { taken: taken.map((each) => ({ question: each.question, why: WHY[each.refused!] })) }) },
    });
  const judge = async (read: Read): Promise<Measured<Verdict[]>> => {
    const verdicts = await llm(c, {
      site: "first-page.judge", tier: "sonnet", schema: JUDGE_SCHEMA, locale: site.locale,
      input: { task: JUDGE_TASK, business: { name: read.business.name, category: read.business.category, town: read.business.town }, pages: site.told ? [] : about, questions: read.questions.map(({ question, title }, index) => ({ index, question, title })) },
    });
    return verdicts.kind === "unmeasured" ? verdicts : { ...verdicts, value: judged(read.questions, verdicts.value.verdicts, site.pages) };
  };

  const first = await propose([]);
  if (first.kind === "unmeasured") return first;
  const one = await judge(first.value);
  if (one.kind === "unmeasured") return one;
  let verdicts = one.value;
  // Nothing open: asked again, told what was turned down and why.
  if (!verdicts.some((each) => each.refused === null)) {
    const again = await propose(verdicts);
    const two = again.kind === "unmeasured" ? again : await judge(again.value);
    if (two.kind === "unmeasured") return two;
    verdicts = [...two.value, ...verdicts];
  }
  const open = verdicts.filter((each) => each.refused === null);
  const best = open[0];
  return measured({
    verdicts,
    chosen: best === undefined ? null : { question: best.question.trim(), title: best.title.trim(), passages: best.facts, nextQuestions: open.slice(1, 3).map((each) => each.question.trim()), business: businessOf(site, first.value.business) },
  }, new Date());
}

const said = (items: readonly string[], most: number): string[] => [...new Set(items.map((item) => item.trim()).filter((item) => item !== ""))].slice(0, most);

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
