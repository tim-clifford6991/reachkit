// SPEC §7 *A fact the business changed* — the customer's own edit in Settings › Your business: a product removed, a fact
// switched off or an answer changed is stored as a set with no call, and the Monday step corrects it beside the site's. The
// step reads each stored set against Settings as it stands then, so an edit undone or made again corrects only what is true.
import { dbAdmin } from "@/lib/db";
import type { BusinessEdits } from "@/lib/site-profile/business/types";
import { FOUNDER_QUESTIONS, type FounderQuestion } from "@/lib/site-profile/knowledge/types";
import { fold, hash, type FactChange } from "./detect";
import { claimSets } from "./store";

const SOURCE = "/app/settings";

const holds = (list: readonly string[] | undefined, item: string): boolean => (list ?? []).some((entry) => fold(entry) === fold(item));

/** What one save took back: each old wording, and the new one where the customer gave it. */
function takenBack(before: BusinessEdits, after: BusinessEdits): { unit: string; old: string; now: string }[] {
  return [
    ...(after.removed.products ?? []).filter((item) => !holds(before.removed.products, item)).map((old) => ({ unit: "product", old, now: "" })),
    ...after.factsOff.filter((item) => !holds(before.factsOff, item)).map((old) => ({ unit: "fact", old, now: "" })),
    ...FOUNDER_QUESTIONS.flatMap((unit) => {
      const old = before.answers[unit], now = after.answers[unit] ?? "";
      return old === undefined || old === now ? [] : [{ unit, old, now }];
    }),
  ];
}

/** Stores each change a save made, for the next Monday step; `true` where one was. The save itself stands either way. */
export async function recordSettingsChanges(siteId: string, before: BusinessEdits, after: BusinessEdits): Promise<boolean> {
  const changed = takenBack(before, after);
  if (changed.length === 0) return false;
  try {
    const { data, error } = await dbAdmin().from("scans").select("id").eq("site_id", siteId).order("created_at", { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const scan = data?.[0]?.id;
    if (scan === undefined) return false;
    const readAt = new Date().toISOString();
    await claimSets(siteId, scan, changed.map(({ unit, old, now }) => ({ key: hash([siteId, SOURCE, unit, old, readAt]), kind: "offering", unit, old: [old], was: old, now, url: SOURCE, readAt })));
    return true;
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_settings_unrecorded", siteId, error: error instanceof Error ? error.message : String(error) }));
    return false;
  }
}

/** The stored Settings sets that still hold, each with the words Settings gives now. */
export async function standingSettings(siteId: string, domain: string): Promise<FactChange[]> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, unit, old, was, source_url, read_at").eq("site_id", siteId).eq("source_url", SOURCE).order("read_at", { ascending: false });
  if (error) throw new Error(`fact-changes: could not read the Settings sets: ${error.message}`);
  if ((data ?? []).length === 0) return [];
  const [{ readConfirmedBusiness }, { confirmedProfile }] = await Promise.all([import("@/lib/site-profile/business/confirmed"), import("@/lib/site-profile/business/confirm")]);
  const read = await readConfirmedBusiness({ siteId, domain });
  // Edits that could not be read are not "nothing removed": the sets wait for the next Monday.
  if (!read.editsRead) return [];
  const offered = confirmedProfile(read).lists.products.map((item) => item.text);
  // An answer changed back and away again is stored twice: the newest is the one a page may still state.
  const seen = new Set<string>();
  return (data ?? []).flatMap((row): FactChange[] => {
    const words = `${row.unit}|${fold(row.was)}`;
    if (seen.has(words)) return [];
    seen.add(words);
    const now = read.edits.answers[row.unit as FounderQuestion] ?? "";
    const stands = row.unit === "product" ? holds(read.edits.removed.products, row.was) : row.unit === "fact" ? holds(read.edits.factsOff, row.was) : now !== row.was;
    if (!stands) return [];
    return [{ key: row.set_key, kind: "offering", unit: row.unit, old: [row.was], was: row.was, now, url: SOURCE, readAt: row.read_at, keeps: offered.filter((item) => fold(item) !== fold(row.was) && fold(item).includes(fold(row.was))) }];
  });
}
