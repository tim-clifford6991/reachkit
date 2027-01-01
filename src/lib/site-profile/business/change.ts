// SPEC §5 — one save from Your Business, or from a list in Settings, applied to the stored decisions.
//
// Pure: it takes the decisions and returns them changed, and leaves every field the save did not name as it was.
import { OWN_FACTS } from "@/lib/config/constants";
import { ownOffer, same, type OwnAsk, type OwnOffer } from "../knowledge/own";
import type { BusinessEdits, BusinessList } from "./types";

type Lists = BusinessEdits["added"];

function withEntry(stored: Lists, list: BusinessList, entry: string): Lists {
  const current = stored[list] ?? [];
  return { ...stored, [list]: current.some((value) => same(value, entry)) ? current : [...current, entry] };
}

const withoutEntry = (stored: Lists, list: BusinessList, entry: string): Lists => ({ ...stored, [list]: (stored[list] ?? []).filter((value) => !same(value, entry)) });

/** An item taken out: the decision is recorded, so no refresh brings it back. */
export const takeOut = (edits: BusinessEdits, list: BusinessList, entry: string): BusinessEdits => ({ ...edits, removed: withEntry(edits.removed, list, entry), added: withoutEntry(edits.added, list, entry) });

/** An item put in, which clears a standing removal of the same text. */
export const putIn = (edits: BusinessEdits, list: BusinessList, entry: string): BusinessEdits => ({ ...edits, added: withEntry(edits.added, list, entry), removed: withoutEntry(edits.removed, list, entry) });

/** One line of what it offers, as a dialog left it. */
export interface OfferChange {
  /** The name it was shown under; `null` for a new line. */
  readonly from: string | null;
  /** Its name now: `null` takes the line out, and an emptied one goes back to the name it first had. */
  readonly to: string | null;
  /** Absent, unchanged; `null`, back to the site's own; empty, taken out. */
  readonly price?: string | null;
}

const withOffers = (edits: BusinessEdits, offers: readonly OwnOffer[]): BusinessEdits => ({ ...edits, own: { ...edits.own, offers: offers.filter((offer) => offer.price !== undefined || offer.was.length > 0) } });

function offerSaved(edits: BusinessEdits, { from, to, price }: OfferChange): BusinessEdits {
  const held = from === null ? undefined : ownOffer(edits.own, from);
  const others = (edits.own.offers ?? []).filter((offer) => offer !== held);
  if (to === null) return from === null ? edits : withOffers(takeOut(edits, "products", from), others);
  const name = to !== "" ? to : (held?.was[0] ?? from ?? "");
  if (name === "") return edits;
  let next = edits;
  if (from === null || !same(from, name)) {
    if (from !== null) next = takeOut(next, "products", from);
    next = putIn(next, "products", name);
  }
  const was = [...new Set([...(held?.was ?? []), ...(from === null ? [] : [from])])].filter((each) => each !== name);
  const kept = price === undefined ? held?.price : (price ?? undefined);
  return withOffers(next, [...others.filter((offer) => !same(offer.name, name)), { name, was, ...(kept === undefined ? {} : { price: kept }) }]);
}

export const offersSaved = (edits: BusinessEdits, changes: readonly OfferChange[]): BusinessEdits => changes.reduce(offerSaved, edits);

/** One buyer's question, as a dialog left it. */
export interface AskChange {
  readonly question: string;
  /** Empty, unanswered; `null` takes the question out. */
  readonly answer: string | null;
}

export function asksSaved(edits: BusinessEdits, changes: readonly AskChange[]): BusinessEdits {
  return changes.reduce((next, { question, answer }) => {
    const rest = (list: readonly string[] | undefined): string[] => (list ?? []).filter((each) => !same(each, question));
    const asks = [...(next.own.asks ?? [])], at = asks.findIndex((ask) => same(ask.question, question));
    if (answer === null) return { ...next, own: { ...next.own, asks: asks.filter((_, n) => n !== at), asksOff: [...rest(next.own.asksOff), question] } };
    const ask: OwnAsk = { question, ...(answer === "" ? {} : { answer }) };
    if (at === -1) asks.push(ask);
    else asks[at] = ask;
    return { ...next, own: { ...next.own, asks, asksOff: rest(next.own.asksOff) } };
  }, edits);
}

/** Whether the business's own lines all reach the writer, whose lists stop at these limits. */
export function withinLimits({ added, own }: BusinessEdits): boolean {
  const offers = new Set([...(added.products ?? []), ...(own.offers ?? []).map((offer) => offer.name)].map((name) => name.trim().toLocaleLowerCase()));
  return offers.size <= OWN_FACTS.OFFERS && (own.asks ?? []).filter((ask) => ask.answer !== undefined).length <= OWN_FACTS.ANSWERS;
}
