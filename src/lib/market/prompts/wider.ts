// src/lib/market/prompts/wider.ts — the tracked questions about the buyer's wider problems, prices and local needs (SPEC §6),
// read from what the site already stores. Pure: no I/O, and nothing here is bought.
import { PAGE_QUESTION_MIN_WORDS } from "@/lib/config/constants";
import { SHAPES, languagePack } from "@/lib/locale/language";
import type { Language, Place } from "@/lib/locale/locales";
import { askedIn, withoutPlace } from "@/lib/locale/place";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { BUSINESS_KINDS, DEFAULT_KIND } from "@/lib/market/kinds";
import { ASKS } from "@/lib/measure/questions";
import { topicWords } from "@/lib/opportunities/intent";
import type { GeneratedPrompt } from "./generate";

export interface WiderSources {
  /** The founder's own answer about what buyers ask: its questions go first, its statements ahead of the pages' problems. */
  founder: string | null;
  /** The site's stored topics with no live page yet, best business fit first. */
  topics: readonly string[];
  /** The "People also ask" questions beside the site's searches. */
  asked: readonly string[];
  /** The problems the site's pages say it solves. */
  problems: readonly string[];
}

type Market = Pick<MarketConclusion, "category" | "synonyms" | "terms" | "job" | "kind">;

const plain = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
const opened = (text: string): string => (text === "" ? text : text[0]!.toUpperCase() + text.slice(1));

/** The founder's answer by its sentences: each question they wrote, marked or not, and each statement. A full stop inside a name ("acme.com")
 *  or a shortened word ends nothing, and a fragment is dropped. */
function founderWords(answer: string | null): { questions: string[]; statements: string[] } {
  const sentences = (answer ?? "").split(/(?<=[!?])\s+|(?<=\.)\s+(?=\p{Lu})|\n+/u).map((text) => text.replace(/^(?:\d+[.)]|[\s\p{P}])+/u, "").trim()).filter((text) => plain(text).split(" ").length >= PAGE_QUESTION_MIN_WORDS);
  // "Es" asks in Spanish and opens a German statement.
  const asks = (text: string): boolean => text.endsWith("?") || (ASKS.test(text) && !/^es\s/i.test(text));
  return { questions: sentences.filter(asks).map((text) => `${plain(text)}?`), statements: sentences.filter((text) => !asks(text)) };
}

/** The wider questions, best first: the founder's own, those the set already asks, then one problem, one price and one local need before
 *  a second of any; the founder's own stand for the first problem. A problem is wider only where it holds none of the market's own names, and is asked only where its subject is the market's. */
export function widerQuestions(a: { sources: WiderSources; market: Market; held: readonly GeneratedPrompt[]; language: Language; place?: Place }): GeneratedPrompt[] {
  const { market, language, place, sources } = a;
  const pack = languagePack(language);
  const names = [market.category, ...market.synonyms, ...(market.terms ?? []).map((term) => term.term)].map((name) => [...topicWords(name, language)]).filter((words) => words.length > 0);
  const about = new Set([...names.flat(), ...topicWords(market.job, language)]);
  const onMarket = (text: string): boolean => [...topicWords(text, language)].some((word) => about.has(word));
  const wider = (text: string): boolean => {
    const words = topicWords(text, language);
    return !names.some((name) => name.every((word) => words.has(word)));
  };
  const shaped = (shape: RegExp) => (text: string): boolean => shape.test(plain(text).toLowerCase());
  const asked = (text: string): GeneratedPrompt => ({ kind: "search", text: askedIn(text, place), wider: true });
  // A stored topic is a search: AI Mode is asked it as typed, ChatGPT as the question it stands for.
  const typed = (text: string): GeneratedPrompt => ({ kind: "search", text, question: askedIn(pack.question(text), place), wider: true });

  const kind = market.kind ?? DEFAULT_KIND;
  const placed = place !== undefined && BUSINESS_KINDS[kind].placed;
  const name = opened(placed ? `${withoutPlace(plain(market.category), place)} in ${place.name}` : plain(market.category));
  const said = founderWords(sources.founder);
  const [problem, ...problems] = [
    ...sources.topics.filter(shaped(SHAPES.problem)).filter((text) => !shaped(SHAPES.price)(text) && wider(text)).map(typed),
    ...sources.asked.filter((text) => shaped(SHAPES.pain)(text) && !shaped(SHAPES.price)(text) && wider(text) && onMarket(text)).map(asked),
    ...[...said.statements, ...sources.problems].map(plain).filter((text) => text.split(" ").length >= PAGE_QUESTION_MIN_WORDS && wider(text) && onMarket(text)).map((text) => asked(pack.wider.problem(opened(text)))),
  ];
  const [price, ...prices] = [
    ...sources.topics.filter(shaped(SHAPES.price)).map(typed),
    ...sources.asked.filter((text) => shaped(SHAPES.price)(text) && onMarket(text)).map(asked),
    ...(name === "" ? [] : [asked(pack.wider.price(name))]),
  ];
  const [local, ...locals] = placed && name !== "" ? (pack.wider.local[kind] ?? []).map((ask) => asked(ask(name))) : [];
  const own = said.questions.map(asked);
  return [
    ...own,
    ...a.held,
    ...(own.length === 0 ? [problem, price, local] : [price, local, problem]).flatMap((one) => one ?? []),
    ...problems,
    ...locals,
    ...prices,
  ];
}
