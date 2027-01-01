// SPEC §5 — what a business says of itself on Your Business, stored beside the founder's answers and never touched by a read.
//
// Pure. A field the business has not given has no key, so the site's own reading stands there.
import { KNOWLEDGE_BASE, OWN_FACTS } from "@/lib/config/constants";

/** One thing it offers, under the name the business gives it. */
export interface OwnOffer {
  readonly name: string;
  /** The names it had before, as the site or the business wrote them. */
  readonly was: readonly string[];
  /** Absent, the site's own prices stand; empty, the business took them out. */
  readonly price?: string;
}

export interface OwnAsk {
  readonly question: string;
  readonly answer?: string;
}

export interface OwnFacts {
  readonly name?: string;
  readonly place?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly area?: string;
  /** One line per day or span, as typed. */
  readonly hours?: string;
  readonly offers?: readonly OwnOffer[];
  readonly asks?: readonly OwnAsk[];
  /** Questions the business took out, which its pages may still answer. */
  readonly asksOff?: readonly string[];
}

/** The single-text fields and the longest each may be. */
const TEXT_CHARS = {
  name: OWN_FACTS.NAME_CHARS,
  place: OWN_FACTS.NAME_CHARS,
  phone: OWN_FACTS.PHONE_CHARS,
  address: OWN_FACTS.LINE_CHARS,
  area: OWN_FACTS.LINE_CHARS,
  hours: KNOWLEDGE_BASE.ANSWER_CHARS,
} as const;

const line = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const records = (value: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : []).filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null).slice(0, max);

/** Whether two names are the same thing: the one comparison every reader of these lines makes. */
export const same = (a: string, b: string): boolean => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** The stored or typed facts, each trimmed and bounded; a blank one is not given. */
export function ownFacts(value: unknown): OwnFacts {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const texts = Object.entries(TEXT_CHARS).flatMap(([field, max]) => {
    // Hours keep their line ends: each line is one day or span.
    const text = field === "hours" && typeof source.hours === "string" ? source.hours.split("\n").map((each) => line(each, max)).filter((each) => each !== "").join("\n").slice(0, max) : line(source[field], max);
    return text === "" ? [] : [[field, text]];
  });
  const offers = records(source.offers, OWN_FACTS.LINES).flatMap((entry): OwnOffer[] => {
    const name = line(entry.name, OWN_FACTS.LINE_CHARS);
    if (name === "") return [];
    const was = (Array.isArray(entry.was) ? entry.was : []).filter((each): each is string => typeof each === "string" && each.trim() !== "");
    return [{ name, was, ...(typeof entry.price === "string" ? { price: line(entry.price, OWN_FACTS.LINE_CHARS) } : {}) }];
  });
  const asks = records(source.asks, OWN_FACTS.LINES).flatMap((entry): OwnAsk[] => {
    const question = line(entry.question, KNOWLEDGE_BASE.ITEM_CHARS), answer = line(entry.answer, KNOWLEDGE_BASE.ANSWER_CHARS);
    return question === "" ? [] : [{ question, ...(answer === "" ? {} : { answer }) }];
  });
  const asksOff = (Array.isArray(source.asksOff) ? source.asksOff : []).filter((each): each is string => typeof each === "string" && each.trim() !== "");
  return {
    ...Object.fromEntries(texts),
    ...(offers.length === 0 ? {} : { offers }),
    ...(asks.length === 0 ? {} : { asks }),
    ...(asksOff.length === 0 ? {} : { asksOff }),
  };
}

/** The business's own line for a thing it offers, by its name now or one it had before. */
export const ownOffer = (own: OwnFacts, name: string): OwnOffer | undefined =>
  own.offers?.find((offer) => same(offer.name, name)) ?? own.offers?.find((offer) => offer.was.some((was) => same(was, name)));
