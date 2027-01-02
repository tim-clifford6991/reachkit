// SPEC §7 *A fact the business changed*: a live comparison with one competitor that states no price of ours gets today's in
// its table, at 0¢. Code lays the row from the page's stored pack as the write would have; no other word changes. The
// version enters review undated, as a fact's correction does.
import { setsHeld } from "@/lib/fact-changes/store";
import { measuredLocale } from "@/lib/locale/locales";
import { opportunityById } from "@/lib/opportunities";
import { addressKey, holdsOf } from "@/lib/publish/take-down/standing";
import type { Actor, TransitionRecord } from "@/lib/publish/types";
import { lastingOn } from "./day-inputs";
import { enterVersion, waitingVersion } from "./edit-live";
import { ownPriceFor, readPack } from "./pipeline/pack";
import { withOwnPrice } from "./pipeline/table";
import { siteSets, versionAt0 } from "./recheck";
import { generateStore } from "./store";
import { waitingFrom } from "./unlink-gone";
import { confirmedForWriting } from "./voice/confirmed";

const BY: Actor = { kind: "system", job: "draft/generate" };

const log = (event: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ event, ...fields }));
const because = (error: unknown): string => (error instanceof Error ? error.message : "error");

/** Each live comparison of the site without our price, with it, entered for review. Returns the versions that entered;
 *  never throws, so it never costs the site its links or its day. */
export async function addOwnPrices(a: { siteId: string; now: Date }): Promise<string[]> {
  try {
    const urls = await comparisonsOf(a.siteId);
    if (urls.length === 0) return [];
    const store = generateStore();
    const [site, report, holdAt, versioned, tried] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId), holdsOf(a.siteId), waitingFrom(a.siteId), triedOn(a.siteId)]);
    if (site === null || report === null) return [];
    const [sets, said] = await Promise.all([siteSets(a.siteId, site, report), confirmedForWriting({ siteId: a.siteId, domain: site.domain })]);

    const addPrice = async (url: string): Promise<string | null> => {
      const live = await store.liveVersionAt(a.siteId, url), pack = readPack(live?.draft.meta);
      if (live === null || pack?.pair === undefined) return null;
      const meta = live.draft.meta as Record<string, unknown>, body = live.draft.body_md ?? "";
      if (holdAt({ meta, transitions: live.draft.transitions, url }) !== null || tried(url, live.draft.id)) return null;
      // Another version of these words still waits: the price is added to what follows it.
      if (versioned.has(live.draft.id) || (await waitingVersion(a.siteId, live.draft.id)) !== null || (await setsHeld(a.siteId, live.draft.opportunity_id)).open) return null;
      const opportunity = await opportunityById(live.draft.opportunity_id);
      if (opportunity === null) return null;
      const ownPrice = ownPriceFor(pack, { facts: sets.facts, profile: sets.profile ?? null, opportunity, lasting: await lastingOn(a.siteId, said, measuredLocale(pack).language) });
      const prices = [pack.profile, sets.profile].flatMap((profile) => profile?.knowledge?.offerings ?? []).flatMap((offering) => offering.prices);
      const priced = withOwnPrice({ ...pack, ownPrice }, body, prices);
      if (ownPrice === null || priced === null) return null;
      const draft = { ...live.draft, meta: { ...meta, pack: { ...pack, ownPrice } } } as typeof live.draft;
      const skip = (why: string): null => (log("own_price_not_added", { siteId: a.siteId, url, why }), null);
      const judged = await versionAt0(draft, body, priced.markdown, { ...sets, opportunity, now: a.now });
      if ("reason" in judged) return skip(judged.reason);
      if (!(judged.checked.patch.body_md ?? "").includes(priced.row)) return skip("repair");
      if (judged.added.length > 0) return skip(`rules:${judged.added.join(",")}`);
      const version = await enterVersion({ siteId: a.siteId, opportunityId: live.draft.opportunity_id, url, live: { ...live, draft }, body: priced.markdown, links: meta.links, checked: judged.checked, correction: { price: ownPrice.text }, step: "price", by: BY, now: a.now });
      if ("why" in version) return skip(version.why);
      log("own_price_added", { siteId: a.siteId, url, draftId: version.draftId });
      return version.draftId;
    };

    const entered: string[] = [];
    for (const url of urls) {
      const draftId = await addPrice(url).catch((error: unknown) => (log("own_price_not_added", { siteId: a.siteId, url, why: because(error) }), null));
      if (draftId !== null) entered.push(draftId);
    }
    return entered;
  } catch (error) {
    return (log("own_prices_failed", { siteId: a.siteId, why: because(error) }), []);
  }
}

/** The addresses of the site's live pages written against one competitor. */
async function comparisonsOf(siteId: string): Promise<string[]> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin().from("publications").select("live_url, drafts(pair:meta->pack->pair)").eq("site_id", siteId).not("published_at", "is", null).is("unpublished_at", null);
  if (error !== null) throw new Error(`own-price: reading publications: ${error.message}`);
  return [...new Set((data ?? []).flatMap((row) => (row.live_url === null || typeof row.drafts?.pair !== "string" ? [] : [row.live_url])))];
}

/** Whether a page already had such a version, made from these same words or stopped by the customer, so none is made twice. */
async function triedOn(siteId: string): Promise<(url: string, liveDraftId: string) => boolean> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin().from("drafts").select("transitions, correction:meta->correction").eq("site_id", siteId).not("meta->correction->price", "is", null);
  if (error !== null) throw new Error(`own-price: reading drafts: ${error.message}`);
  const made = (data ?? []).map((row) => ({ ...(row.correction as { at: string; from: string }), last: (Array.isArray(row.transitions) ? (row.transitions as Partial<TransitionRecord>[]) : []).at(-1) }));
  return (url, liveDraftId) => made.some(({ at, from, last }) => addressKey(at) === addressKey(url) && (from === liveDraftId || (last?.to === "skipped" && last.actor?.kind === "customer")));
}
