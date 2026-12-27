// SPEC §7 *A live page changes four ways only*: a live page gains one link to another (`./link-plan`), at 0¢. Code copies
// the live version and links the words that already name the other page, or adds a line to the page's See also list. The
// version enters review undated, as a fact's correction does.
import { LINK_BACKS_A_RUN } from "@/lib/config/constants";
import { setsHeld } from "@/lib/fact-changes/store";
import type { Language } from "@/lib/locale/locales";
import { writingLocale } from "@/lib/locale/site";
import { opportunityById } from "@/lib/opportunities";
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { persist } from "@/lib/opportunities/derive/persist";
import { addressKey, type OwnLivePage } from "@/lib/opportunities/refresh";
import { readOpportunity } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import { isOwnRefresh, linkBackOf, type Opportunity } from "@/lib/opportunities/types";
import { holdsOf } from "@/lib/publish/take-down/standing";
import type { Actor } from "@/lib/publish/types";
import { waitingVersion } from "./edit-live";
import { linkPlan, withLink } from "./link-plan";
import { siteSets, versionAt0, type RecheckWorld } from "./recheck";
import { linksOf } from "./rules/text";
import { generateStore } from "./store";

const BY: Actor = { kind: "system", job: "draft/links" };

/** The day's links planned over the site's live pages, then every open one made and entered for review, or ended with
 *  why in the log. Returns the versions that entered review. A row whose page has another version waiting is left for a
 *  later run; a pair ended without a link rests for §6's floor. */
export async function addLinkBacks(a: { siteId: string; now: Date }): Promise<string[]> {
  const store = generateStore(), opportunities = opportunityStore();
  const [pages, locale] = await Promise.all([opportunities.refreshPages(a.siteId), writingLocale(a.siteId)]);
  // An update whose version is live is finished; a queued one would hold the page's one open place forever.
  for (const { row } of pages) if (row.status === "queued" && isOwnRefresh(row)) await opportunities.markDone(row.id);
  const held = (await opportunities.clusterable(a.siteId)).filter((row) => row.type === "refresh_page").map(readOpportunity);
  const waiting = held.filter((row) => row.status === "open" || row.status === "queued").filter((row) => !pages.some((page) => page.row.id === row.id));
  const linkOf = (row: Opportunity): string | null => (linkBackOf(row) === null ? null : addressKey(linkBackOf(row)!.url));
  const tried = held.flatMap((row) => (linkOf(row) === null || pastRefreshFloor(row.createdAt, a.now) ? [] : [`${addressKey(row.targetRef)}>${linkOf(row)}`]));
  const { created } = await persist({ candidates: linkPlan(pages, { at: a.now, language: locale.language, busy: new Map(waiting.map((row) => [addressKey(row.targetRef), linkOf(row)])), tried: new Set(tried) }) });
  const rows = [...waiting.filter((row) => linkBackOf(row) !== null), ...created];
  if (rows.length === 0) return [];
  const [site, report, holdAt] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId), holdsOf(a.siteId)]);
  if (site === null || report === null) return [];
  const sets = await siteSets(a.siteId, site, report);
  const entered: string[] = [];
  for (const row of rows.slice(0, LINK_BACKS_A_RUN)) {
    const draftId = await addLink({ ...a, row, pages, language: locale.language, holdAt, sets }).catch((error: unknown) => (log(a.siteId, row, error instanceof Error ? error.message : "error"), null));
    if (draftId !== null) entered.push(draftId);
  }
  return entered;
}

const log = (siteId: string, row: Opportunity, why: string): void => console.log(JSON.stringify({ event: "link_not_added", siteId, opportunityId: row.id, url: row.targetRef, why }));

async function addLink(a: { siteId: string; now: Date; row: Opportunity; pages: readonly OwnLivePage[]; language: Language; holdAt: Awaited<ReturnType<typeof holdsOf>>; sets: Omit<RecheckWorld, "opportunity" | "now"> }): Promise<string | null> {
  const store = generateStore(), opportunities = opportunityStore(), url = a.row.targetRef, link = linkBackOf(a.row)!;
  const ended = async (why: string): Promise<null> => (log(a.siteId, a.row, why), await opportunities.markDone(a.row.id), null);
  const [live, newer] = await Promise.all([store.liveVersionAt(a.siteId, url), store.liveVersionAt(a.siteId, link.url)]);
  if (live === null || newer === null) return ended("not_live");
  const { transition } = await import("@/lib/publish/machine");
  const waiting = await waitingVersion(a.siteId, live.draft.id);
  if (waiting === "not_live") return ended("not_live");
  if (waiting !== null) {
    // A version copied from words that are no longer live would undo what replaced them: it ends, and its link is made again.
    const from = ((await store.draftById(waiting.id))?.meta as { correction?: { from?: unknown } } | null)?.correction?.from;
    if (waiting.state !== "in_review" || typeof from !== "string" || from === live.draft.id) return null;
    if (!(await transition(waiting.id, "skipped", BY, { at: a.now, reason: "live_changed" })).ok) return null;
    await opportunities.reopenIfQueued(a.row.id);
  } else if (a.row.status !== "open") return null;
  const meta = (live.draft.meta ?? {}) as Record<string, unknown>, body = live.draft.body_md ?? "";
  if (a.holdAt({ meta, transitions: live.draft.transitions, url }) !== null) return ended("held");
  if (linksOf(body).includes(link.url)) return ended("linked");
  if ((await setsHeld(a.siteId, live.draft.opportunity_id)).open) return null;
  const opportunity = await opportunityById(live.draft.opportunity_id);
  if (opportunity === null) return ended("no_topic");
  const linked = withLink(a.pages, { url, publishedAt: live.publishedAt, row: a.row, markdown: body }, link, a.language);
  if (linked === null) return ended("no_room");
  const judged = await versionAt0(live.draft, body, linked.markdown, { ...a.sets, opportunity, now: a.now });
  if ("reason" in judged) return ended(judged.reason);
  const { checked } = judged;
  // The verdict is on the battery's mended copy, so words the mending cut were never judged.
  if (!(checked.patch.body_md ?? "").includes(linked.added)) return ended("repair");
  if (judged.added.length > 0) return ended(`rules:${judged.added.join(",")}`);
  const links = [...(Array.isArray(meta.links) ? meta.links : []), { url: link.url, label: link.title, source: "known", why: { kind: "newer" } }];
  const draftId = await store.insertDraft({
    site_id: a.siteId, opportunity_id: a.row.id, state: "generating", title: live.draft.title, body_md: linked.markdown, grounded_fact: live.draft.grounded_fact, attribution: live.draft.attribution, scheduled_for: null,
    meta: { ...meta, links, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : live.publishedAt.toISOString(), checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { at: url, from: live.draft.id, link: link.url } },
  });
  await store.patchDraft(draftId, { claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: true });
  const { enterReview } = await import("@/lib/publish/attempt/window");
  const entry = await enterReview({ draftId, at: a.now, by: BY });
  if (entry.kind !== "entered") {
    log(a.siteId, a.row, entry.reason);
    await transition(draftId, "needs_attention", BY, { at: a.now, reason: `step_failed:link_${entry.reason}` });
    return null;
  }
  console.log(JSON.stringify({ event: "link_added", siteId: a.siteId, url, draftId }));
  return draftId;
}
