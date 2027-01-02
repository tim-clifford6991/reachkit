// SPEC §7 — the customer's edit of a live page, saved as a new version at the same address.
//
// A live row is never edited. The first save whose words differ from the live version writes a new
// `drafts` row for a `refresh_page` at the page's own address and for its own search: what every
// refresh is. The row starts as a copy of the live text, is held in `needs_attention`, takes the
// customer's words through the editor's own writer (`./edit`, the same battery and claim check),
// and a save that passes enters review on a fresh window as a stopped page the customer fixed does.
// Every move goes through `transition()`; the live version stays live until the new one publishes
// over it. No model is asked and nothing is bought: 0¢.
//
// One version of an address waits at a time. A version already written and
// not yet out refuses the save with its id; a refresh only planned gives
// way to the customer's words.
import { DRAFT_EDIT_MAX_CHARS } from "@/lib/config/constants";
import type { Actor, State } from "@/lib/publish/types";
import { sameFaq, storedFaq, type FaqEntry } from "@/lib/publish/render/faq";
import { editChars, keptTitle, saveDraftEdit, type DraftEditOutcome } from "./edit";
import { generateStore, type DraftPatch, type DraftRow } from "./store";

export interface LiveEdit {
  siteId: string;
  userId: string;
  /** The version the address serves now. */
  liveDraftId: string;
  title: string;
  bodyMd: string;
  description: string;
  /** Absent leaves the live version's questions. */
  faq?: readonly FaqEntry[];
  at?: Date;
}

export type LiveEditOutcome =
  /** The words are the live version's: nothing was written. */
  | { ok: true; changed: false }
  | { ok: true; changed: true; draftId: string; state: "in_review" | "needs_attention"; passed: boolean; told: boolean; saved: Extract<DraftEditOutcome, { ok: true }> | null }
  | { ok: false; refused: "not_editable" | "not_live" | "too_large" }
  /** A version of this address is already written; `draftId` is null when
   *  another save created it a moment ago. */
  | { ok: false; refused: "pending_version"; draftId: string | null };

/** A version in these states is written and not yet out. */
const WAITING: readonly State[] = ["generating", "in_review", "approved", "publishing", "failed", "needs_attention"];

type Meta = Record<string, unknown>;

export async function startLiveEdit(a: LiveEdit): Promise<LiveEditOutcome> {
  const at = a.at ?? new Date();
  const by: Actor = { kind: "customer", userId: a.userId };
  const store = generateStore();
  const live = await store.draftById(a.liveDraftId);
  if (live === null || live.site_id !== a.siteId) return { ok: false, refused: "not_editable" };
  if (live.state !== "published") return { ok: false, refused: "not_live" };
  if (editChars(a) > DRAFT_EDIT_MAX_CHARS) return { ok: false, refused: "too_large" };
  const served = await servedAt(a.siteId, a.liveDraftId);
  if (served === null) return { ok: false, refused: "not_live" };

  const meta: Meta = typeof live.meta === "object" && live.meta !== null ? { ...(live.meta as Meta) } : {};
  const title = keptTitle(a.title, live.title);
  const unchanged =
    (a.faq === undefined || sameFaq(a.faq, storedFaq(meta))) &&
    title === (live.title ?? "") &&
    a.bodyMd === (live.body_md ?? "") &&
    a.description === (typeof meta.description === "string" ? meta.description : "");
  if (unchanged) return { ok: true, changed: false };

  const [{ opportunityStore }, { readOpportunity }] = await Promise.all([import("@/lib/opportunities/store"), import("@/lib/opportunities/row")]);
  const opportunities = opportunityStore();
  const own = await opportunities.byId(live.opportunity_id);
  if (own === null) return { ok: false, refused: "not_editable" };

  const refreshes = await refreshesAt(a.siteId, served.url);
  const waiting = waitingIn(refreshes);
  if (waiting !== null) return { ok: false, refused: "pending_version", draftId: waiting.id };

  const { transition } = await import("@/lib/publish/machine");
  await (await import("@/lib/fact-changes/stop")).editWins(a.siteId, a.liveDraftId, by, at);
  for (const refresh of refreshes) {
    for (const draft of refresh.drafts) {
      if (draft.state === "planned") await transition(draft.id, "skipped", by, { at, reason: "live_edit" });
    }
    // A refresh whose version is live is finished; any other gives way.
    if (refresh.drafts.some((draft) => draft.state === "published")) await opportunities.markDone(refresh.id);
    else await opportunities.markDismissed(refresh.id);
  }

  const { refreshOfPage } = await import("@/lib/opportunities/refresh");
  const { persist } = await import("@/lib/opportunities/derive/persist");
  const { created } = await persist({
    candidates: [refreshOfPage({ url: served.url, publishedAt: served.publishedAt, row: readOpportunity(own) }, "edited", at)],
  });
  const opportunity = created[0];
  if (opportunity === undefined) return { ok: false, refused: "pending_version", draftId: null };

  // The live version's dating and its fact's change are its own, and the new words are what move it.
  for (const key of ["datedAs", "mendOf", "correction", "correctedAt"]) delete meta[key];
  const draftId = await store.insertDraft({
    site_id: a.siteId,
    opportunity_id: opportunity.id,
    state: "generating",
    title: live.title,
    body_md: live.body_md,
    grounded_fact: live.grounded_fact,
    attribution: live.attribution,
    scheduled_for: null,
    meta,
  });
  await transition(draftId, "needs_attention", by, { at, reason: "live_edit" });

  const done = await saveDraftEdit({ siteId: a.siteId, draftId, title, bodyMd: a.bodyMd, description: a.description, ...(a.faq === undefined ? {} : { faq: a.faq }), at });
  const saved = done.ok ? done : null, passed = saved?.passed === true;
  if (!passed) return { ok: true, changed: true, draftId, state: "needs_attention", passed, told: false, saved };
  const { enterReview } = await import("@/lib/publish/attempt/window");
  const entry = await enterReview({ draftId, at, by });
  return {
    ok: true,
    changed: true,
    draftId,
    state: entry.kind === "not_entered" ? "needs_attention" : "in_review",
    passed,
    told: entry.kind === "entered" && entry.told,
    saved,
  };
}

/** The version of a live page's address already written and not yet out,
 *  which a save would answer `pending_version` with; `null` where none
 *  waits, and `"not_live"` where a save would answer that. */
export async function waitingVersion(siteId: string, liveDraftId: string): Promise<{ id: string; state: State } | null | "not_live"> {
  const served = await servedAt(siteId, liveDraftId);
  if (served === null) return "not_live";
  return waitingIn(await refreshesAt(siteId, served.url));
}

function waitingIn(refreshes: { drafts: { id: string; state: State }[] }[]): { id: string; state: State } | null {
  return refreshes.flatMap((refresh) => refresh.drafts).find((draft) => WAITING.includes(draft.state)) ?? null;
}

/** The address a version is live at now, and when it went live there. */
async function servedAt(siteId: string, draftId: string): Promise<{ url: string; publishedAt: Date } | null> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("live_url, published_at, unpublished_at")
    .eq("site_id", siteId)
    .eq("draft_id", draftId);
  if (error !== null) throw new Error(`edit-live: reading publications: ${error.message}`);
  const row = (data ?? []).find((each) => each.live_url !== null && each.published_at !== null && each.unpublished_at === null);
  return row === undefined ? null : { url: row.live_url!, publishedAt: new Date(row.published_at!) };
}

/** The open or queued refreshes of an address, each with its drafts. */
async function refreshesAt(siteId: string, address: string): Promise<{ id: string; drafts: { id: string; state: State }[] }[]> {
  const { dbAdmin } = await import("@/lib/db");
  const { urlKey } = await import("./links/select");
  const db = dbAdmin();
  const opened = await db
    .from("opportunities")
    .select("id, target_ref")
    .eq("site_id", siteId)
    .eq("type", "refresh_page")
    .in("status", ["open", "queued"]);
  if (opened.error !== null) throw new Error(`edit-live: reading opportunities: ${opened.error.message}`);
  const key = urlKey(address);
  const ids = (opened.data ?? []).filter((row) => row.target_ref !== null && urlKey(row.target_ref) === key).map((row) => row.id);
  if (ids.length === 0) return [];
  const written = await db.from("drafts").select("id, state, opportunity_id").in("opportunity_id", ids);
  if (written.error !== null) throw new Error(`edit-live: reading drafts: ${written.error.message}`);
  return ids.map((id) => ({ id, drafts: (written.data ?? []).filter((draft) => draft.opportunity_id === id) as { id: string; state: State }[] }));
}

/** A live page with its links changed or our price added, already judged at 0¢, as a new undated version entered for review. One that does
 *  not enter ends `skipped` with why, so it never holds its page. */
export async function enterVersion(a: {
  siteId: string;
  opportunityId: string;
  url: string;
  live: { draft: DraftRow; publishedAt: Date };
  body: string;
  links: unknown;
  checked: { patch: DraftPatch };
  correction: { link: string } | { unlinked: string[] } | { price: string };
  step: "link" | "unlink" | "price";
  by: Actor;
  now: Date;
}): Promise<{ draftId: string } | { why: string }> {
  const store = generateStore(), { draft, publishedAt } = a.live, meta = (draft.meta ?? {}) as Meta, { patch } = a.checked;
  const draftId = await store.insertDraft({
    site_id: a.siteId, opportunity_id: a.opportunityId, state: "generating", title: draft.title, body_md: a.body, grounded_fact: draft.grounded_fact, attribution: draft.attribution, scheduled_for: null,
    meta: { ...meta, links: a.links, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : publishedAt.toISOString(), checks: (patch.meta as { checks?: unknown }).checks, correction: { at: a.url, from: draft.id, ...a.correction } },
  });
  const why = await (async () => {
    await store.patchDraft(draftId, { claim_check: patch.claim_check, rule_failures: patch.rule_failures, hard_rules_passed: true });
    const entry = await (await import("@/lib/publish/attempt/window")).enterReview({ draftId, at: a.now, by: a.by });
    return entry.kind === "entered" ? null : entry.reason;
  })().catch(() => "error");
  if (why === null) return { draftId };
  await (await import("@/lib/publish/machine")).transition(draftId, "skipped", a.by, { at: a.now, reason: `step_failed:${a.step}_${why}` });
  return { why };
}
