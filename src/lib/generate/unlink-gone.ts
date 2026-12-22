// SPEC §7 *A live page changes four ways only*: a link on a live page to one of the customer's own pages that is gone is
// unwrapped, as the live check at publish unwraps it, and no other byte of the page changes. Gone takes three answers,
// so a page only unreachable for now keeps its link: the address's own 404 or 410, the home page answering in the same
// check, and a second source (this pass's crawl no longer lists it; for a page of ours, it was taken down past put-back).
import { TAKE_DOWN } from "@/lib/config/constants";
import { setsHeld } from "@/lib/fact-changes/store";
import { opportunityById } from "@/lib/opportunities";
import { checkLinks, withoutGoneLinks, type AskAddress } from "@/lib/publish/links/live";
import { holdsOf } from "@/lib/publish/take-down/standing";
import type { Actor, State } from "@/lib/publish/types";
import { readSiteProfile } from "@/lib/site-profile";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { waitingVersion } from "./edit-live";
import { onSite, urlKey } from "./links/select";
import { siteSets, versionAt0, type RecheckWorld } from "./recheck";
import { linksOf } from "./rules/text";
import { generateStore } from "./store";

const BY: Actor = { kind: "system", job: "draft/generate" };
/** The states a version copied from a live page waits in, so a second run finds the first's. */
const WAITING: readonly State[] = ["generating", "in_review", "approved", "publishing", "failed"];

const log = (event: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ event, ...fields }));

/** The pass's link step: on each live page ReachKit may still change, its gone links into the customer's own site
 *  unwrapped, as one undated version entered for review. Only the inventory this pass crawled counts, never a free
 *  re-scan's smaller one. Returns the versions that entered review; never throws, so it never fails the pass. */
export async function unlinkGonePages(a: { siteId: string; domain: string; since: Date; now?: Date; ask?: AskAddress }): Promise<string[]> {
  try {
    const now = a.now ?? new Date(), profile = await readSiteProfile(a.domain);
    if (profile === null || profile.refreshedAt < a.since) return (log("live_links_unchecked", { siteId: a.siteId, why: "no_fresh_crawl" }), []);
    const store = generateStore();
    const pages = (await store.livePages(a.siteId)).map((page) => ({ url: page.url, links: linksOf(page.markdown).filter((link) => onSite(link, a.domain)) })).filter((page) => page.links.length > 0);
    if (pages.length === 0) return [];
    const gone = await goneAddresses({ ...a, now, urls: pages.flatMap((page) => page.links), listed: new Set(profile.inventory.map((row) => urlKey(row.url))) });
    const due = pages.filter((page) => page.links.some((link) => gone.has(urlKey(link) ?? "")));
    if (due.length === 0) return [];
    const [site, report, holdAt, waiting] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId), holdsOf(a.siteId), waitingFrom(a.siteId)]);
    if (site === null || report === null) return [];
    const sets = await siteSets(a.siteId, site, report), entered: string[] = [];
    for (const { url } of due) {
      const draftId = await unlinkPage({ siteId: a.siteId, domain: a.domain, url, now, gone, holdAt, waiting, sets }).catch((error: unknown) => (log("live_link_not_removed", { siteId: a.siteId, url, why: error instanceof Error ? error.message : "error" }), null));
      if (draftId !== null) entered.push(draftId);
    }
    return entered;
  } catch (error) {
    return (log("live_links_failed", { siteId: a.siteId, why: error instanceof Error ? error.message : "error" }), []);
  }
}

/** The `urlKey`s, as the pages spell them, of the customer's own pages that are gone; none where the home page did not
 *  answer 2xx, and none on the hosted host unless its own root did. Both sides are read at the address they serve at now. */
async function goneAddresses(a: { siteId: string; domain: string; now: Date; urls: string[]; listed: ReadonlySet<string | null>; ask?: AskAddress }): Promise<Set<string>> {
  const [{ publishDb }, { hostedHostOfSite, storedAddressesNow }] = await Promise.all([import("@/lib/publish/db"), import("@/lib/publish/destinations/hosted/store")]);
  const [host, addressNow] = await Promise.all([hostedHostOfSite(a.siteId), storedAddressesNow(a.siteId)]);
  const roots = [`https://${a.domain}/`, ...(host === null ? [] : [`https://${host}/`])], answers = await checkLinks([...roots, ...a.urls], a.ask);
  const up = roots.map((root) => answers.find((link) => urlKey(link.url) === urlKey(root))?.http ?? 0).map((http) => http >= 200 && http < 300);
  if (!up[0]) return new Set();
  const { data, error } = await publishDb().from<{ live_url: string | null; unpublished_at: string | null }>("publications").select("live_url, unpublished_at").eq("site_id", a.siteId);
  if (error !== null) throw new Error(`unlink-gone: reading publications: ${error.message}`);
  const settled = a.now.getTime() - TAKE_DOWN.PUT_BACK_DAYS * DAY_MS, served = (url: string) => urlKey(addressNow(url));
  const hosted = (key: string) => host !== null && key.split(/[/?]/)[0] === host.replace(/^www\./, "");
  return new Set(answers.flatMap((link) => {
    const key = served(link.url);
    if (link.status !== "gone" || key === null || (hosted(key) && !up[1])) return [];
    const ours = (data ?? []).filter((row) => row.live_url !== null && served(row.live_url) === key);
    // The crawl reads the customer's own host only, so a hosted address with no publication is never gone by it.
    const agrees = ours.length === 0 ? !hosted(key) && !a.listed.has(key) : ours.every((row) => row.unpublished_at !== null && Date.parse(row.unpublished_at) < settled);
    return agrees ? [urlKey(link.url)!] : [];
  }));
}

/** The live versions a version still waiting was copied from. */
async function waitingFrom(siteId: string): Promise<Set<string>> {
  const { publishDb } = await import("@/lib/publish/db");
  const { data, error } = await publishDb().from<{ correction: { from?: unknown } | null }>("drafts").select("correction:meta->correction").eq("site_id", siteId).in("state", [...WAITING]);
  if (error !== null) throw new Error(`unlink-gone: reading drafts: ${error.message}`);
  return new Set((data ?? []).flatMap((row) => (typeof row.correction?.from === "string" ? [row.correction.from] : [])));
}

async function unlinkPage(a: { siteId: string; domain: string; url: string; now: Date; gone: ReadonlySet<string>; holdAt: Awaited<ReturnType<typeof holdsOf>>; waiting: ReadonlySet<string>; sets: Omit<RecheckWorld, "opportunity" | "now"> }): Promise<string | null> {
  const store = generateStore(), live = await store.liveVersionAt(a.siteId, a.url);
  const skip = (why: string): null => (log("live_link_not_removed", { siteId: a.siteId, url: a.url, why }), null);
  if (live === null) return skip("not_live");
  const meta = (live.draft.meta ?? {}) as Record<string, unknown>, body = live.draft.body_md ?? "";
  if (a.holdAt({ meta, transitions: live.draft.transitions, url: a.url }) !== null) return skip("held");
  if (a.waiting.has(live.draft.id) || (await waitingVersion(a.siteId, live.draft.id)) !== null || (await setsHeld(a.siteId, live.draft.opportunity_id)).open) return skip("waiting");
  const { markdown: body_md, removed } = withoutGoneLinks(body, { domain: a.domain, gone: a.gone });
  if (removed.length === 0) return null;
  const opportunity = await opportunityById(live.draft.opportunity_id);
  if (opportunity === null) return skip("no_topic");
  const judged = await versionAt0(live.draft, body, body_md, { ...a.sets, opportunity, now: a.now });
  if ("reason" in judged) return skip(judged.reason);
  if (judged.added.length > 0) return skip(`rules:${judged.added.join(",")}`);
  const unlinked = removed.map((link) => link.url), { checked } = judged;
  const links = Array.isArray(meta.links) ? (meta.links as { url?: unknown }[]).filter((link) => !a.gone.has(urlKey(String(link.url)) ?? "")) : meta.links;
  const draftId = await store.insertDraft({
    site_id: a.siteId, opportunity_id: live.draft.opportunity_id, state: "generating", title: live.draft.title, body_md, grounded_fact: live.draft.grounded_fact, attribution: live.draft.attribution, scheduled_for: null, cost_cents: 0,
    meta: { ...meta, links, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : live.publishedAt.toISOString(), checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { at: a.url, from: live.draft.id, unlinked } },
  });
  const { transition } = await import("@/lib/publish/machine");
  // No edge leaves `generating` for `skipped`, so a version that cannot enter review passes through and ends at once.
  const ended = async (why: string): Promise<null> => {
    if ((await transition(draftId, "needs_attention", BY, { at: a.now, reason: `step_failed:unlink_${why}` })).ok) await transition(draftId, "skipped", BY, { at: a.now, reason: `unlink_${why}` });
    return skip(why);
  };
  try {
    await store.patchDraft(draftId, { claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: true });
    const { enterReview } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now });
    if (entry.kind !== "entered") return ended(entry.reason);
  } catch {
    return ended("error");
  }
  log("live_link_removed", { siteId: a.siteId, url: a.url, draftId, removed: unlinked });
  return draftId;
}
