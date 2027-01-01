// SPEC §7 *A fact the business changed* — the customer's own edit on Your Business: a product removed, renamed or repriced, a
// fact switched off or an answer changed is stored as a set with no call, and the Monday step corrects it beside the site's. The
// step reads each stored set against the edits as they stand then, so an edit undone or made again corrects only what is true.
import { dbAdmin } from "@/lib/db";
import type { Language } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import type { BusinessEdits } from "@/lib/site-profile/business/types";
import { knowledgeOf } from "@/lib/site-profile/knowledge/merge";
import { ownOffer } from "@/lib/site-profile/knowledge/own";
import { FOUNDER_QUESTIONS, type FounderQuestion, type Offering, type StoredKnowledge } from "@/lib/site-profile/knowledge/types";
import { fold, hash, type FactChange } from "./detect";
import { claimSets } from "./store";

const SOURCE = "/app/settings";
/** Marks a buyer's question's answer among the founder's own. */
const ASK = "ask:";

type Taken = Pick<FactChange, "kind" | "unit" | "old" | "was" | "now">;

const holds = (list: readonly string[] | undefined, item: string): boolean => (list ?? []).some((entry) => fold(entry) === fold(item));

/** The name a thing goes by now, where it was renamed. */
const renamed = (edits: BusinessEdits, name: string): string => {
  const now = ownOffer(edits.own, name)?.name;
  return now === undefined || fold(now) === fold(name) ? "" : now;
};

const answerOf = (edits: BusinessEdits, unit: string): string =>
  (unit.startsWith(ASK) ? edits.own.asks?.find((ask) => fold(ask.question) === fold(unit.slice(ASK.length)))?.answer : edits.answers[unit as FounderQuestion]) ?? "";

/** An offering's prices as a page's sentence states them. */
const priceLine = (name: string, prices: readonly string[]): string => (prices.length === 0 ? "" : `${name}: ${prices.join(", ")}`);
const pricesIn = (text: string, language: Language): Figure[] => figuresIn(text, language).filter((figure) => figure.kind === "price");

/** The offering a price line names, as it is offered now. */
const offeredAs = (offerings: readonly Offering[], edits: BusinessEdits, name: string): Offering | undefined =>
  offerings.find((offering) => fold(offering.name) === fold(name)) ?? offerings.find((offering) => fold(offering.name) === fold(renamed(edits, name)));

/** Each price a save changed or took out, one set per currency; a price that states no figure is on no page to correct. */
function repriced(stored: StoredKnowledge, before: BusinessEdits, after: BusinessEdits, language: Language): Taken[] {
  const offerings = knowledgeOf(stored, after, true).offerings;
  return knowledgeOf(stored, before, true).offerings.flatMap((offering) => {
    const next = offeredAs(offerings, after, offering.name);
    if (next === undefined) return [];
    const was = priceLine(offering.name, offering.prices), now = priceLine(next.name, next.prices);
    const kept = pricesIn(now, language), gone = pricesIn(was, language).filter((figure) => !kept.some((same) => same.key === figure.key && same.values.some((value) => figure.values.includes(value))));
    return [...new Set(gone.map((figure) => figure.key))].map((unit): Taken => ({ kind: "price", unit, old: [...new Set(gone.filter((figure) => figure.key === unit).flatMap((figure) => figure.values))], was, now }));
  });
}

/** What one save took back: each old wording, and the new one where the customer gave it. */
function takenBack(before: BusinessEdits, after: BusinessEdits): Taken[] {
  const said = (unit: string, was: string, now: string): Taken => ({ kind: "offering", unit, old: [was], was, now });
  return [
    ...(after.removed.products ?? []).filter((item) => !holds(before.removed.products, item)).map((old) => said("product", old, renamed(after, old))),
    ...after.factsOff.filter((item) => !holds(before.factsOff, item)).map((old) => said("fact", old, "")),
    ...[...FOUNDER_QUESTIONS, ...(before.own.asks ?? []).map((ask) => `${ASK}${ask.question}`)].flatMap((unit) => {
      const old = answerOf(before, unit), now = answerOf(after, unit);
      return old === "" || old === now ? [] : [said(unit, old, now)];
    }),
  ];
}

/** Stores each change a save made, for the next Monday step; `true` where one was. The save itself stands either way. */
export async function recordSettingsChanges(siteId: string, before: BusinessEdits, after: BusinessEdits, stored: StoredKnowledge): Promise<boolean> {
  try {
    const changed = [...takenBack(before, after), ...(before.own.offers === after.own.offers ? [] : repriced(stored, before, after, (await siteLocale(siteId)).language))];
    if (changed.length === 0) return false;
    const { data, error } = await dbAdmin().from("scans").select("id").eq("site_id", siteId).order("created_at", { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const scan = data?.[0]?.id;
    if (scan === undefined) return false;
    const readAt = new Date().toISOString();
    await claimSets(siteId, scan, changed.map((change) => ({ ...change, key: hash([siteId, SOURCE, change.unit, change.was, readAt]), url: SOURCE, readAt })));
    return true;
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_settings_unrecorded", siteId, error: error instanceof Error ? error.message : String(error) }));
    return false;
  }
}

/** The stored Settings sets that still hold, each with the words Settings gives now. */
export async function standingSettings(siteId: string, domain: string): Promise<FactChange[]> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, kind, unit, old, was, source_url, read_at").eq("site_id", siteId).eq("source_url", SOURCE).order("read_at", { ascending: false });
  if (error) throw new Error(`fact-changes: could not read the Settings sets: ${error.message}`);
  if ((data ?? []).length === 0) return [];
  const [{ readConfirmedBusiness }, { confirmedProfile }] = await Promise.all([import("@/lib/site-profile/business/confirmed"), import("@/lib/site-profile/business/confirm")]);
  const [read, { language }] = await Promise.all([readConfirmedBusiness({ siteId, domain }), siteLocale(siteId)]);
  // Edits that could not be read are not "nothing removed": the sets wait for the next Monday.
  if (!read.editsRead) return [];
  const offerings = knowledgeOf(read.knowledge, read.edits, true).offerings;
  const offered = confirmedProfile(read).lists.products.map((item) => item.text);
  // An answer changed back and away again is stored twice: the newest is the one a page may still state.
  const seen = new Set<string>();
  return (data ?? []).flatMap((row): FactChange[] => {
    const words = `${row.unit}|${fold(row.was)}`;
    if (seen.has(words)) return [];
    seen.add(words);
    if (row.kind === "price") {
      const name = row.was.slice(0, row.was.lastIndexOf(": ")), old = row.old as string[];
      const offering = offeredAs(offerings, read.edits, name), now = offering === undefined ? "" : priceLine(offering.name, offering.prices);
      const states = (text: string): boolean => pricesIn(text, language).some((figure) => figure.key === row.unit && figure.values.some((value) => old.includes(value)));
      if (states(now)) return [];
      const still = offerings.filter((other) => other !== offering).map((other) => priceLine(other.name, other.prices)).filter(states);
      return [{ key: row.set_key, kind: "price", unit: row.unit, old, was: row.was, now, url: SOURCE, readAt: row.read_at, ...(still.length === 0 ? {} : { still }) }];
    }
    const now = row.unit === "product" ? renamed(read.edits, row.was) : answerOf(read.edits, row.unit);
    const stands = row.unit === "product" ? holds(read.edits.removed.products, row.was) : row.unit === "fact" ? holds(read.edits.factsOff, row.was) : now !== row.was;
    if (!stands) return [];
    return [{ key: row.set_key, kind: "offering", unit: row.unit, old: [row.was], was: row.was, now, url: SOURCE, readAt: row.read_at, keeps: offered.filter((item) => fold(item) !== fold(row.was) && fold(item).includes(fold(row.was))) }];
  });
}
