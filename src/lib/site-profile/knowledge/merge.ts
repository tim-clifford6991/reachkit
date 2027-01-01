// SPEC §0 "Knowledge base" · §5 — the base as a reader sees it: every page's reading and the
// founder's answers, as one shape.
//
// Pure. No database, no clock, no model call.
//
// **The founder's answers come first in their list.** An answer the founder
// gives "is a fact with the founder as its source" (§5), and where they
// have said who buys from them, that outranks what a page was read to say.
import { KNOWLEDGE_BASE } from "@/lib/config/constants";
import { takenOut } from "../business/confirm";
import type { BusinessEdits } from "../business/types";
import { isBuyerQuestion, isSpecificAudience } from "./clean";
import { ownOffer, same, type OwnFacts } from "./own";
import { isNeverRead } from "./priority";
import {
  KNOWLEDGE_LISTS,
  type Differentiator,
  type FounderAnswers,
  type KnowledgeBase,
  type KnowledgeItem,
  type KnowledgeList,
  type Offering,
  type StoredKnowledge,
} from "./types";

const FOUNDER = { kind: "founder" } as const;

/** What the founder's own words add to each list, first in it. The byline is not an item: it is §7's. */
function founderSays(name: KnowledgeList, answers: FounderAnswers, own: OwnFacts): string[] {
  const asks = own.asks ?? [];
  const wrong = stated(answers.wrong);
  const said: Partial<Record<KnowledgeList, readonly (string | undefined)[]>> = {
    audience: [answers.buyers],
    questions: [answers.asked, ...asks.map((ask) => ask.question)],
    // Named as a mistake, so no page states it as true.
    proof: [answers.result, wrong === null ? undefined : `Customers often get this wrong before they buy: ${wrong}`, ...asks.flatMap((ask) => (ask.answer === undefined ? [] : [`${ask.question} ${ask.answer}`]))],
    places: [own.place, own.area],
  };
  return (said[name] ?? []).flatMap((text) => stated(text) ?? []);
}

/** What a list keeps of a page's reading (`./clean.ts`), applied here too so a page read before the
 * rule is cleaned without a new read. The founder's answer is never judged. */
const READ_KEEPS: Partial<Record<KnowledgeList, (text: string) => boolean>> = {
  audience: isSpecificAudience,
  questions: (text) => isBuyerQuestion(text),
};

function stated(value: string | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text === "" ? null : text;
}

function unique<T>(entries: readonly T[], keyOf: (entry: T) => string, max: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const entry of entries) {
    const key = keyOf(entry).toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
    if (out.length === max) break;
  }
  return out;
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return unique([...a, ...b], (text) => text, KNOWLEDGE_BASE.PAGE_ITEMS * 2);
}

/** The base as one site's decisions leave it; `whole` keeps the read lines past the writer's limits, for the screen that lists them. */
export const knowledgeOf = (stored: StoredKnowledge, edits: BusinessEdits, whole = false): KnowledgeBase =>
  knowledgeBase({ whole, stored, answers: edits.answers, own: edits.own, removed: edits.removed.products, added: edits.added.products });

/** `removed` is the products the customer took out, which the pages still name; `added`, those they put in. */
export function knowledgeBase(a: { whole?: boolean; stored: StoredKnowledge; answers: FounderAnswers; own?: OwnFacts; removed?: readonly string[] | undefined; added?: readonly string[] | undefined }): KnowledgeBase {
  const removed = takenOut(a.removed);
  const own = a.own ?? {};
  const askedOff = takenOut(own.asksOff);
  // The pages in read order, the home page's links first. A reading stored
  // off a gallery or an account page before those were left unread is not used.
  const pages = a.stored.pages.filter((page) => !isNeverRead(page.url));

  // One offering per name: the first page to name it is its address, and
  // what later pages add to it is added.
  const offerings = new Map<string, Offering>();
  for (const page of pages) {
    for (const offering of page.reading.offerings) {
      const read = { ...offering, name: ownOffer(own, offering.name)?.name ?? offering.name };
      if (removed(read.name)) continue;
      const key = read.name.toLocaleLowerCase();
      const held = offerings.get(key);
      offerings.set(
        key,
        held === undefined
          ? { ...read, source: { kind: "page", url: page.url } }
          : {
              ...held,
              features: union(held.features, read.features),
              prices: union(held.prices, read.prices),
              uses: union(held.uses, read.uses),
            }
      );
    }
  }

  // A price the business gave or took out is theirs, and a line that still gives the old one goes with it.
  const priced = [...offerings.values()].map((offering): Offering => {
    const price = ownOffer(own, offering.name)?.price;
    if (price === undefined) return offering;
    const kept = (texts: readonly string[]): string[] => texts.filter((text) => !offering.prices.some((old) => text.includes(old)));
    return { ...offering, features: kept(offering.features), uses: kept(offering.uses), prices: price === "" ? [] : [price], source: price === "" ? offering.source : FOUNDER };
  });
  // Theirs come first, so no limit on what the pages name cuts them.
  const theirs = unique([...(a.added ?? []), ...(own.offers ?? []).map((offer) => offer.name)].map((name) => name.trim()).filter((name) => name !== "" && !removed(name) && !priced.some((offering) => same(offering.name, name))), (name) => name, KNOWLEDGE_BASE.OFFERINGS).map((name): Offering => {
    const price = ownOffer(own, name)?.price ?? "";
    return { name, features: [], prices: price === "" ? [] : [price], uses: [], source: FOUNDER };
  });

  const touched = (offering: Offering): boolean => ownOffer(own, offering.name) !== undefined;

  const list = (name: KnowledgeList): KnowledgeItem[] => {
    const read = pages.flatMap((page) =>
      page.reading[name]
        .filter(READ_KEEPS[name] ?? (() => true))
        .map((text): KnowledgeItem => ({ text, source: { kind: "page", url: page.url } }))
    );
    // A question the pages also ask keeps its page, answered here or not.
    const said = founderSays(name, a.answers, own).map((text): KnowledgeItem => (name === "questions" ? read.find((item) => same(item.text, text)) : undefined) ?? { text, source: FOUNDER });
    return unique(
      [...said, ...read].filter((item) => name !== "questions" || !askedOff(item.text)),
      (item) => item.text,
      a.whole === true ? Infinity : KNOWLEDGE_BASE.ITEMS
    );
  };

  const edge = stated(a.answers.edge);
  const differentiators = unique<Differentiator>(
    [
      ...(edge === null ? [] : [{ text: edge, rival: null, source: FOUNDER }]),
      ...pages.flatMap((page) =>
        page.reading.differentiators.map((entry) => ({ ...entry, source: { kind: "page" as const, url: page.url } }))
      ),
    ],
    (entry) => entry.text,
    KNOWLEDGE_BASE.ITEMS
  );

  return {
    offerings: [...theirs, ...priced.filter(touched), ...priced.filter((offering) => !touched(offering))].slice(0, a.whole === true ? Infinity : KNOWLEDGE_BASE.OFFERINGS),
    differentiators,
    hours: own.hours !== undefined ? own.hours.split("\n").map((text) => ({ text, source: FOUNDER })) : unique((a.stored.hours ?? []).filter((row) => !isNeverRead(row.url)).map(({ text, url }) => ({ text, source: { kind: "page" as const, url } })), (item) => item.text, KNOWLEDGE_BASE.ITEMS),
    ...(Object.fromEntries(KNOWLEDGE_LISTS.map((name) => [name, list(name)])) as Record<
      KnowledgeList,
      KnowledgeItem[]
    >),
    byline: stated(a.answers.byline),
    pagesRead: a.stored.pages.length,
    readAt: a.stored.readAt === null ? null : new Date(a.stored.readAt),
  };
}

/** Whether the base says anything at all. */
export function knowledgeIsEmpty(base: KnowledgeBase): boolean {
  return (
    base.offerings.length === 0 &&
    base.differentiators.length === 0 &&
    base.hours.length === 0 &&
    base.byline === null &&
    KNOWLEDGE_LISTS.every((name) => base[name].length === 0)
  );
}
