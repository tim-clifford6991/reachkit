// SPEC §7 — the customer takes one live page down, and puts it back within
// `TAKE_DOWN.PUT_BACK_DAYS`. Take down is `unpublish()` with the customer as actor and reason
// `take_down`, for the live version at the address; an older one still live beside it is first
// marked replaced, so none comes back. Setting `unpublished_at` is what makes the hosted row answer
// 410 and drops it from the sitemap, feed and links. Its topic is dropped for good and an unsent
// refresh of the address is stopped: the system never puts the page back. Put back is §9's
// `unpublished → published`: the customer only, after their own take-down. The destination is asked
// first, then the row's `unpublished_at` is cleared and every draft the take-down stopped takes the
// edge, from any of them. No row is deleted and no text edited.
import { after } from "next/server";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { adapterFor as defaultAdapterFor } from "../destinations";
import type { AnnounceSend } from "../destinations/hosted/announce";
import { transition } from "../machine";
import { canPutBack, PUT_BACK_REASON, TAKE_DOWN_REASON, wentWithAccount } from "../take-down/standing";
import type {
  Actor,
  DestinationAdapter,
  DestinationKind,
  State,
} from "../types";
import { invalidateHosted } from "../destinations/hosted/cache";
import { REPLACED } from "../destinations/hosted/moved";
import { liveVersionsAt, PUBLICATION_COLUMNS, unpublish, type PublicationRow } from "./unpublish";

export interface TakeDownDeps {
  adapterFor?: (destination: DestinationKind) => DestinationAdapter | null;
  announce?: AnnounceSend;
}

export type TakeDownResult = { ok: true } | { ok: false; refused: "not_live" | "failed" };
/** `matchedEntry` rides `claim_recheck` only: the entry the page matched, in the customer's own words. */
export type PutBackResult = { ok: true } | { ok: false; refused: "not_open" | "address_taken" | "failed" | "claim_recheck"; matchedEntry?: string };

/** States a refresh that has not gone out can be stopped from. */
const STOPPABLE: readonly State[] = ["planned", "in_review", "needs_attention"];

export async function takeDown(a: { draftId: string; userId: string; at?: Date; deps?: TakeDownDeps }): Promise<TakeDownResult> {
  const at = a.at ?? new Date();
  const by: Actor = { kind: "customer", userId: a.userId };
  // A retry after a partial take-down starts from the draft's own row even when that one is already down.
  const drafted = await publicationsOf("draft_id", a.draftId);
  const row = drafted.find(isLive) ?? drafted.find((each) => each.published_at !== null && each.live_url !== null);
  if (row === undefined || row.live_url === null) return { ok: false, refused: "not_live" };

  const versions = await liveVersionsAt({ siteId: row.site_id, destination: row.destination, liveUrl: row.live_url });
  if (versions === null) return { ok: false, refused: "failed" };
  const [live, ...older] = versions;
  const atAddress = await publicationsAt(row.site_id, row.live_url);
  // The versions it replaced are the same page: their drafts stop with it, and every version's topic is dropped.
  const replaced = [...older, ...atAddress.filter((each) => each.unpublish_outcome === REPLACED)].map((each) => each.draft_id);
  // Nothing live but a draft still published: an earlier press took the address down and did not finish.
  const down = live ?? atAddress.find((each) => each.unpublish_outcome === "removed");
  if (down === undefined || (live === undefined && !(await draftsOf([down.draft_id, ...replaced])).some((each) => each.state === "published"))) return { ok: false, refused: "not_live" };
  if (older.length > 0) {
    const stopped = await dbAdmin().from("publications").update({ unpublished_at: at.toISOString(), unpublish_outcome: REPLACED }).in("id", older.map((each) => each.id));
    if (stopped.error !== null) return { ok: false, refused: "failed" };
  }
  if (live !== undefined) {
    const own = { draftId: live.draft_id, publicationId: live.id, by, at, reason: TAKE_DOWN_REASON, announceAddress: false };
    const result = await unpublish({ ...own, ...(a.deps?.adapterFor === undefined ? {} : { adapterFor: a.deps.adapterFor }) });
    if (!result.ok) return { ok: false, refused: "failed" };
  }
  if (row.destination === "hosted") await announceAfterResponse(row.site_id, [row.live_url], a.deps?.announce);

  // A draft left behind is answered as failed, so the next press finishes it.
  const settled = await moveAll([down.draft_id, ...replaced], "unpublished", by, { at, reason: TAKE_DOWN_REASON });
  // After the move, never undoing it: the page is down whether or not these rows are written.
  try {
    const topics = await opportunitiesOf([down.draft_id, ...replaced]);
    await stopRefreshesOf(row.site_id, row.live_url, topics, by, at);
    await dropTopics(topics);
  } catch (error) {
    console.log(JSON.stringify({ event: "take_down_settle_failed", draftId: a.draftId, because: String(error) }));
  }
  return settled ? { ok: true } : { ok: false, refused: "failed" };
}

/** Moves each of these drafts still on the other side of `published ↔ unpublished`; `false` where one stayed. */
async function moveAll(ids: readonly string[], to: "published" | "unpublished", by: Actor, opts: { at: Date; reason: string }): Promise<boolean> {
  const from: State = to === "published" ? "unpublished" : "published";
  const states = new Map((await draftsOf(ids)).map((each) => [each.id, each.state]));
  let all = true;
  for (const id of new Set(ids)) if (states.get(id) === from) all = (await transition(id, to, by, opts)).ok && all;
  return all;
}

export async function putBack(a: { draftId: string; userId: string; at?: Date; deps?: TakeDownDeps }): Promise<PutBackResult> {
  const at = a.at ?? new Date();
  const by: Actor = { kind: "customer", userId: a.userId };
  const draft = (await draftsOf([a.draftId]))[0];
  if (draft === undefined || draft.state !== "unpublished" || !canPutBack(draft.transitions, at)) {
    return { ok: false, refused: "not_open" };
  }
  const restorable = (each: PublicationRow): boolean =>
    each.live_url !== null && each.unpublished_at !== null && each.unpublish_outcome === "removed";
  const own = await publicationsOf("draft_id", a.draftId);
  const mine = own.find(restorable) ?? own.find(isLive) ?? own.find((each) => each.live_url !== null && each.unpublish_outcome === REPLACED);
  if (mine === undefined || mine.live_url === null) return { ok: false, refused: "not_open" };

  const atAddress = await publicationsAt(mine.site_id, mine.live_url);
  const live = await liveVersionsAt({ siteId: mine.site_id, destination: mine.destination, liveUrl: mine.live_url });
  if (live === null) return { ok: false, refused: "failed" };
  const replaced = atAddress.filter((each) => each.unpublish_outcome === REPLACED).map((each) => each.draft_id);
  /** The drafts this put-back moves, the live version's own last: while it waits, a later press can still finish. */
  const toMove = async (own: string): Promise<string[]> =>
    (await draftsOf([...replaced, own])).filter((each) => each.state === "unpublished" && canPutBack(each.transitions, at)).map((each) => each.id).sort((x, y) => Number(x === own) - Number(y === own));
  if (live.length > 0) {
    // Live with its own draft still stopped: an earlier press put the address back and did not finish.
    const rest = await toMove(live[0]!.draft_id);
    if (!rest.includes(live[0]!.draft_id)) return { ok: false, refused: "address_taken" };
    return (await moveAll(rest, "published", by, { at, reason: PUT_BACK_REASON })) ? { ok: true } : { ok: false, refused: "failed" };
  }
  // The version the take-down took down: this draft's own, or, from a version it replaced, the newest one stopped there.
  const row = restorable(mine) ? mine : atAddress.find(restorable);
  if (row === undefined || row.live_url === null) return { ok: false, refused: "not_open" };
  // Every draft that take-down stopped comes back, the replaced versions' too; only the one row goes live again.
  const open = await toMove(row.draft_id);
  if (!open.includes(row.draft_id)) return { ok: false, refused: "not_open" };

  const destination = row.destination as DestinationKind;
  const adapter = (a.deps?.adapterFor ?? defaultAdapterFor)(destination);
  // Before the destination is asked: a page the list now forbids never answers, even for a moment.
  const { claimRecheckOutstanding, outstandingMatch } = await import("@/lib/generate");
  if (await claimRecheckOutstanding(row.draft_id)) return { ok: false, refused: "claim_recheck", ...(await outstandingMatch(row.draft_id)) };
  const restored = await adapter?.restore({ id: row.id, siteId: row.site_id });
  if (restored?.ok !== true) return { ok: false, refused: "failed" };

  const written = await dbAdmin().from("publications").update({ unpublished_at: null, unpublish_outcome: null }).eq("id", row.id);
  // Unrecorded, the address still answers 410: the drafts stay put, so a later try finishes it.
  if (written.error !== null) return { ok: false, refused: "failed" };
  if (destination === "hosted") invalidateHosted({ siteId: row.site_id, publicationId: row.id });
  const settled = await moveAll(open, "published", by, { at, reason: PUT_BACK_REASON });

  if (destination === "hosted") await announceAfterResponse(row.site_id, [row.live_url], a.deps?.announce);
  return settled ? { ok: true } : { ok: false, refused: "failed" };
}

/** A deleted account paid for again: every page its deletion took down is live again at its address, each version as it
 *  stood; one the never-claim list now forbids stays down. `false` where a later try still has a page to finish. */
export async function putBackWithAccount(a: { siteId: string; userId: string; at?: Date; deps?: TakeDownDeps }): Promise<boolean> {
  const at = a.at ?? new Date();
  const by: Actor = { kind: "customer", userId: a.userId };
  const drafts = await everyRow(() => dbAdmin().from("drafts").select("id, transitions").eq("site_id", a.siteId).eq("state", "unpublished").order("id"));
  if (drafts.error !== null) return false;
  const down = drafts.data.filter((each) => wentWithAccount(each.transitions) && canPutBack(each.transitions, at));
  if (down.length === 0) return true;
  const rows = await everyRow(() => dbAdmin().from("publications").select(PUBLICATION_COLUMNS).eq("site_id", a.siteId).not("live_url", "is", null).order("id"));
  if (rows.error !== null) return false;

  const { claimRecheckOutstanding } = await import("@/lib/generate");
  const back: string[] = [];
  let all = true;
  for (const { id } of down) {
    // A row already live is an earlier try that stopped before its draft moved.
    const row = rows.data.find((each) => each.draft_id === id && (isLive(each) || each.unpublish_outcome === "removed"));
    if (row === undefined || (await claimRecheckOutstanding(id))) continue;
    if (!isLive(row)) {
      const restored = await (a.deps?.adapterFor ?? defaultAdapterFor)(row.destination as DestinationKind)?.restore({ id: row.id, siteId: a.siteId });
      const written = restored?.ok === true ? await dbAdmin().from("publications").update({ unpublished_at: null, unpublish_outcome: null }).eq("id", row.id) : null;
      if (written === null || written.error !== null) {
        all = false;
        continue;
      }
    }
    if (row.destination === "hosted") back.push(row.live_url!);
    all = (await transition(id, "published", by, { at, reason: PUT_BACK_REASON })).ok && all;
  }
  invalidateHosted({ siteId: a.siteId });
  if (back.length > 0) await announceAfterResponse(a.siteId, back, a.deps?.announce);
  return all;
}

/** SPEC §7's one ping per change, sent once the press has its answer; outside a request scope it is awaited in place. */
async function announceAfterResponse(siteId: string, urls: readonly string[], send: AnnounceSend | undefined): Promise<void> {
  const { announceHosted } = await import("../destinations/hosted/announce");
  const ping = () => announceHosted({ siteId, urls, ...(send === undefined ? {} : { send }) });
  try {
    after(ping);
  } catch {
    await ping();
  }
}

function isLive(row: PublicationRow): boolean {
  return row.live_url !== null && row.published_at !== null && row.unpublished_at === null;
}

async function publicationsOf(column: "draft_id", value: string): Promise<PublicationRow[]> {
  const { data, error } = await dbAdmin().from("publications").select(PUBLICATION_COLUMNS).eq(column, value);
  return error !== null || data === null ? [] : data;
}

/** Every publication of the site at one address, newest first. */
async function publicationsAt(siteId: string, liveUrl: string): Promise<PublicationRow[]> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .select(PUBLICATION_COLUMNS)
    .eq("site_id", siteId)
    .eq("live_url", liveUrl);
  if (error !== null || data === null) return [];
  return [...data].sort((x, y) => (y.published_at ?? "").localeCompare(x.published_at ?? ""));
}

interface DraftRow {
  id: string;
  state: State;
  transitions: unknown;
  opportunity_id: string | null;
}

async function draftsOf(ids: readonly string[]): Promise<DraftRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, state, transitions, opportunity_id")
    .in("id", [...ids]);
  return error !== null || data === null ? [] : data.map((row) => ({ ...row, state: row.state as State }));
}

/** The distinct rows these drafts were written for. */
async function opportunitiesOf(draftIds: readonly string[]): Promise<string[]> {
  const drafts = await draftsOf(draftIds);
  return [...new Set(drafts.flatMap((draft) => (draft.opportunity_id === null ? [] : [draft.opportunity_id])))];
}

/** Dropped for good, as a stopped topic is, `done` included: the customer did not want a page on it. */
async function dropTopics(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await dbAdmin()
    .from("opportunities")
    .update({ status: "dismissed", stopped: true })
    .in("id", [...ids])
    .in("status", ["open", "queued", "done"]);
  if (error !== null) throw new Error(`take-down: dropping topics: ${error.message}`);
}

/** An unsent refresh of the address would put the page back without the customer: its draft is stopped and an
 *  unwritten row dismissed. The taken-down versions' own rows are not among them. */
async function stopRefreshesOf(siteId: string, liveUrl: string, own: readonly string[], by: Actor, at: Date): Promise<void> {
  const db = dbAdmin();
  const { data } = await db
    .from("opportunities")
    .select("id")
    .eq("site_id", siteId)
    .eq("type", "refresh_page")
    .eq("target_ref", liveUrl)
    .in("status", ["open", "queued"]);
  const ids = (data ?? []).map((row) => row.id).filter((id) => !own.includes(id));
  if (ids.length === 0) return;
  const { data: drafts } = await db
    .from("drafts")
    .select("id, state, opportunity_id")
    .in("opportunity_id", ids);
  const stoppable = (drafts ?? []).filter((draft) => STOPPABLE.includes(draft.state as State));
  await Promise.all(stoppable.map((draft) => transition(draft.id, "skipped", by, { at, reason: TAKE_DOWN_REASON })));
  const written = new Set((drafts ?? []).map((draft) => draft.opportunity_id));
  const { opportunityStore } = await import("@/lib/opportunities/store");
  await Promise.all(ids.filter((id) => !written.has(id)).map((id) => opportunityStore().markDismissed(id)));
}
