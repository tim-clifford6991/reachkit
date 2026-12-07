// SPEC §7 *Refreshes of our own pages* (owner rulings 1, 3 and 4, 2026-12-04): a fact the business changed on its own
// site is corrected in place on every live page of ours that states it, once per set, outside the seven dated days
// and outside "one page a day". Every version enters review in this step, so the set takes one window from this step's
// clock, and the Monday mail that follows it is the set's one notice, with its one stop (`./stop.ts`).
import { siteRulesOf } from "@/lib/generate/pipeline/battery";
import { withCostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { siteSets } from "@/lib/generate/recheck";
import { generateStore } from "@/lib/generate/store";
import { siteLocale } from "@/lib/locale/site";
import { readMeasuredText } from "@/lib/measure/text";
import { opportunityById } from "@/lib/opportunities";
import { addressKey, stoppedRefreshes } from "@/lib/opportunities/refresh";
import { correctPage } from "./correct";
import { askedChanges, changedPages, lastTwoReads, type FactChange } from "./detect";
import { mentionsOn, type LiveWords, type Whose } from "./match";
import { setAsideUnconfirmed } from "./stop";
import { claimSets, setPages, setsHeld, storePages, type SetPage } from "./store";

/** How often a page left uncorrected is tried, its first pass and the next. */
const TRIES = 2;

/** The newest scans of each kind read for a change (RUNBOOK §9): at most ~1,040 buffers on reachkit.app's history. */
const RECENT_SCANS = 12;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** The rivals a place may name: each recorded name or domain, and a domain's own name. */
function rivalNames(rivals: readonly string[]): string[] {
  return [...new Set(rivals.flatMap((rival) => [rival, ...(/\./.test(rival) && (rival.split(".")[0] ?? "").length >= 4 ? [rival.split(".")[0]!] : [])]))];
}

/** The live version's words, each place a figure may stand. */
function liveWords(title: string | null, body: string, meta: Record<string, unknown>): LiveWords {
  const faq = Array.isArray(meta.faq) ? (meta.faq as { question?: unknown; answer?: unknown }[]).filter((pair) => typeof pair?.question === "string" && typeof pair.answer === "string") : [];
  return { title: title ?? "", heading: text(meta.heading), description: text(meta.description), faq: faq as { question: string; answer: string }[], body };
}

/** The pass's fact step: what changed, and each page that states it corrected or listed. It never throws, so it never
 *  fails the pass or holds back its mail. `left` counts the pages the round's time ran out before. */
export async function correctChangedFacts(a: { siteId: string; domain: string; scanId: string; now: Date; untilMs: number }): Promise<{ left: number }> {
  try {
    const locale = await siteLocale(a.siteId), { language } = locale;
    const reads = (await readMeasuredText({ siteId: a.siteId, customerOnly: true, recent: RECENT_SCANS })).map((read) => ({ url: read.url, text: read.text, at: read.measuredAt, ...(read.rendered === true ? { rendered: true as const } : {}) }));
    const judged = changedPages(lastTwoReads(reads), language);
    const changes = await withCostContext({ scanId: a.scanId, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" }, (cost) => askedChanges(cost, { siteId: a.siteId, pages: judged, locale }));
    if (changes === null) return { left: 0 };
    if (changes.length > 0) await claimSets(a.siteId, a.scanId, changes);
    await setAsideUnconfirmed(a.siteId, changes, judged.map((page) => page.after.url));
    if (changes.length === 0) return { left: 0 };
    for (const change of changes) console.log(JSON.stringify({ event: "fact_change_set", siteId: a.siteId, set: change.key, kind: change.kind, old: change.old, was: change.was, now: change.now, url: change.url }));
    const store = generateStore();
    const [site, report] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId)]);
    if (site === null || report === null) return { left: 0 };
    const whose: Whose = { name: siteRulesOf(site, report).businessName, domain: a.domain, rivals: rivalNames(site.rivals) };
    const [stopped, stored, world] = await Promise.all([stoppedRefreshes(a.siteId), setPages(a.siteId, changes.map((change) => change.key)), siteSets(a.siteId, site, report)]);
    const pages = new Map(changes.map((change) => [change.key, new Map((stored.get(change.key) ?? []).map((page) => [page.url, page]))]));
    // The window opens at this step's own clock, never the pass's earlier one, so it runs from the mail's moment.
    const opened = new Date(Math.max(a.now.getTime(), Date.now()));
    let left = 0;
    for (const url of [...new Set((await store.livePages(a.siteId)).map((page) => page.url))]) {
      if (Date.now() > a.untilMs) {
        left++;
        continue;
      }
      const live = await store.liveVersionAt(a.siteId, url);
      if (live === null || (live.draft.body_md ?? "") === "") continue;
      const meta = (typeof live.draft.meta === "object" && live.draft.meta !== null ? live.draft.meta : {}) as Record<string, unknown>;
      const words = liveWords(live.draft.title, live.draft.body_md ?? "", meta);
      const held = await setsHeld(a.siteId, live.draft.opportunity_id);
      if (held.open) continue;
      const tried = (change: FactChange) => pages.get(change.key)?.get(url);
      const spent = (page: SetPage | undefined) => page?.draftId != null && page.outcome.startsWith("left:") && (page.tries >= TRIES || page.scan === a.scanId);
      const due = changes.filter((change) => !held.keys.has(change.key) && !spent(tried(change)));
      const mentions = mentionsOn(words, due, whose, language);
      const touched = due.filter((change) => mentions.some((mention) => mention.set === change.key));
      if (touched.length === 0) continue;
      // A page whose title, H1 or table states the figure is about it, and may be rewritten around the new one.
      const about = (set: string) => (mentions.some((m) => m.set === set && ["title", "heading", "cell"].includes(m.place)) ? { about: mentions.filter((m) => m.set === set).length } : {});
      const record = (outcome: { draftId: string | null; outcome: string; cents: number; live?: string }) => {
        for (const change of touched) pages.get(change.key)!.set(url, { url, ...outcome, ...(outcome.outcome === "corrected" ? about(change.key) : {}), cents: (tried(change)?.cents ?? 0) + outcome.cents, tries: (tried(change)?.tries ?? 0) + (outcome.draftId === null ? 0 : 1), scan: a.scanId });
      };
      // The customer's words, and a page whose refresh they stopped, are theirs: listed, never corrected.
      const why = typeof meta.first_edited_at === "string" ? "edited" : stopped.has(addressKey(url)) ? "stopped" : null;
      if (why !== null) {
        record({ draftId: null, outcome: `left:${why}`, cents: 0, live: live.draft.id });
        continue;
      }
      const corrected = async () => {
        const opportunity = await opportunityById(live.draft.opportunity_id);
        if (opportunity === null) return { draftId: null, outcome: "left:no_topic", cents: 0 };
        return correctPage({ siteId: a.siteId, scanId: a.scanId, url, live, words, mentions: mentions.filter((mention) => touched.some((change) => change.key === mention.set)), changes: touched, world: { ...world, opportunity, now: a.now }, language, locale, now: opened, priorCents: Math.max(0, ...touched.map((change) => tried(change)?.cents ?? 0)) });
      };
      // One page that cannot be corrected leaves the rest to be.
      record(await corrected().catch((error: unknown) => (console.warn(JSON.stringify({ event: "fact_not_corrected", siteId: a.siteId, url, why: error instanceof Error ? error.message : "error" })), { draftId: null, outcome: "left:error", cents: 0 })));
    }
    for (const change of changes) {
      const kept: SetPage[] = [...pages.get(change.key)!.values()];
      await storePages(a.siteId, change.key, kept, kept.some((page) => page.outcome === "corrected") ? opened : null);
    }
    return { left };
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_change_failed", siteId: a.siteId, error: error instanceof Error ? error.message : String(error) }));
    return { left: 0 };
  }
}
