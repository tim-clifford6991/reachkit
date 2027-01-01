// BUILD §9 — `publish()`: the delivery after the claim, and the outcome written exactly as it happened.
//  1. The adapter is called after the claim, never inside it: the `publications` row comes first.
//  2. `verify_due_at` is set wherever there is an address to check.
// Written as it happened, never inferred from the switch: a page that went out mid-pause is delivered, one that did not is failed.
import { PUBLISH_DELIVER_TIMEOUT_MS, PUBLISH_VERIFY_DELAY_H } from "@/lib/config/constants";
import { dbAdmin, type Json } from "@/lib/db";
import { adapterFor as defaultAdapterFor } from "../destinations";
import { invalidateHosted } from "../destinations/hosted/cache";
import type { GuardDeps } from "../machine";
import { transition } from "../machine";
import type {
  Actor,
  DeliveryResult,
  DestinationAdapter,
  DestinationKind,
  FailureReason,
  RenderedPage,
} from "../types";
import { checkPageLinks, type AskAddress } from "../links/live";
import { withCitations } from "@/lib/generate/citations";
import { claim, type HeldBy } from "./claim";
import { slugOf } from "../destinations/hosted/moved";
import { liveVersions, liveVersionsAt } from "./unpublish";
import type { AnnounceSend } from "../destinations/hosted/announce";

export type { FailureReason } from "../types";

/** The reasons a repeated attempt could clear, the only ones §9's "retry ×3" covers; the rest need the customer, so the
 *  page goes to `needs_attention` at once. Policy, so here, while the union lives in the leaf. */
export const RETRYABLE: readonly FailureReason[] = Object.freeze([
  "network",
  "timeout",
  "destination_unavailable",
  "rate_limited",
] as const);

export function isRetryable(reason: FailureReason): boolean {
  return RETRYABLE.includes(reason);
}

export type PublishResult =
  | { ok: true; publicationId: string; liveUrl?: string; alreadyPublished: boolean }
  | { ok: false; reason: FailureReason; attemptNo: number }
  /** `matchedEntry` rides the `claim_recheck` hold only: the customer's own words (BUILD §8 hard rule 4). */
  | { ok: false; reason: "held"; heldBy: HeldBy; matchedEntry?: string }
  | { ok: false; reason: "taken" };

export interface PublishArgs {
  draftId: string;
  destination: DestinationKind;
  by: Actor;
  at?: Date;
  deps?: GuardDeps;
  /** The adapter registry, injected so a test drives a stub without a destination. */
  adapterFor?: (kind: DestinationKind) => DestinationAdapter | null;
  /** How the change is announced (`../destinations/hosted/announce.ts`), injected for suites; the engine passes none. */
  announce?: AnnounceSend;
  /** How the live check asks an address (`../links/live.ts`), injected for suites; the engine passes none. */
  askAddress?: AskAddress;
}

export async function publish(a: PublishArgs): Promise<PublishResult> {
  const at = a.at ?? new Date();
  const resolve = a.adapterFor ?? defaultAdapterFor;

  const claimed = await claim({
    draftId: a.draftId,
    destination: a.destination,
    by: a.by,
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
  });
  if (!claimed.ok) return claimed;

  // Already delivered, its outcome unrecorded: reconciled to `published`, never sent again, the adapter not called.
  if (claimed.alreadyPublished) {
    // The attempt that delivered it may have died before its clear.
    if (a.destination === "hosted") invalidateHosted({ siteId: claimed.siteId });
    const row = await readOutcome(claimed.publicationId);
    await transition(a.draftId, "published", a.by, {
      at,
      ...(a.deps === undefined ? {} : { deps: a.deps }),
      reason: "already_delivered",
    });
    return {
      ok: true,
      publicationId: claimed.publicationId,
      ...(row?.live_url == null ? {} : { liveUrl: row.live_url }),
      alreadyPublished: true,
    };
  }

  const adapter = resolve(a.destination);
  if (adapter === null) {
    return failWith(a, claimed.publicationId, claimed.attemptNo, "no_destination", at);
  }

  const rendered = await renderedPage(a.draftId);
  // A failed read says nothing about the draft: retryable, never "needs attention".
  if (rendered === "unread") return failWith(a, claimed.publicationId, claimed.attemptNo, "network", at);
  if (rendered === null) {
    return failWith(a, claimed.publicationId, claimed.attemptNo, "destination_rejected", at);
  }
  const slug = rendered.updateOf === undefined ? await freeSlug(rendered.slug, { draftId: a.draftId, siteId: claimed.siteId, destination: a.destination }) : rendered.slug;
  if (slug === null) return failWith(a, claimed.publicationId, claimed.attemptNo, "network", at);
  // SPEC §7: every link is asked once, and the page that goes out links none that is gone.
  const page = await withLiveLinks({ ...rendered, slug }, a.draftId, at, a.askAddress);

  // Everything above has committed. The egress seam bounds each request (BUILD §6.4); `PUBLISH_DELIVER_TIMEOUT_MS` bounds
  // the whole attempt, since several slow requests would otherwise hold a claim open unbounded.
  let result: DeliveryResult;
  try {
    result = await withinDeliveryBound(adapter.deliver(page, a.draftId));
  } catch {
    // A throw says nothing about the destination: retryable `timeout`, and the idempotency key reconciles a landed delivery.
    result = { ok: false, reason: "timeout" };
  }

  if (!result.ok) {
    const reason = result.reason ?? "destination_unavailable";
    return failWith(a, claimed.publicationId, claimed.attemptNo, reason, at);
  }

  const publishedAt = at;
  const liveUrl = result.liveUrl ?? null;
  const live = liveUrl === null ? [] : await liveVersionsAt({ siteId: claimed.siteId, destination: a.destination, liveUrl });
  // Unread, an older version could stay live beside this one: retried, and nothing goes live meanwhile.
  if (live === null) return failWith(a, claimed.publicationId, claimed.attemptNo, "network", at);
  const replaced = live.filter((row) => row.id !== claimed.publicationId);
  // Only an update replaces a live page: an address taken since it was chosen is chosen again by the retry.
  if (page.updateOf === undefined && replaced.length > 0) return failWith(a, claimed.publicationId, claimed.attemptNo, "network", at);
  // One write: this version delivered, and the versions it replaces stop being live at its moment (no row deleted).
  const recorded = await dbAdmin().rpc("publish_delivered", {
    p_id: claimed.publicationId,
    p_replaced: replaced.map((row) => row.id),
    p_row: {
      delivery_state: "delivered",
      // The address's Google reading is the new version's until the next weekly pass reads it.
      ...(replaced[0]?.search_reading == null ? {} : { search_reading: replaced[0].search_reading as Json }),
      published_at: publishedAt.toISOString(),
      live_url: liveUrl,
      // `publish_delivered` copies this not-null column as sent, so leaving it out fails every delivery.
      made_live_by_us: true,
      verify_due_at:
        liveUrl === null
          ? null
          : new Date(publishedAt.getTime() + PUBLISH_VERIFY_DELAY_H * 3600_000).toISOString(),
    },
  });
  // Never published without its address: a retryable failure, and the retry's idempotency key reconciles.
  if (recorded.error !== null) return failWith(a, claimed.publicationId, claimed.attemptNo, "network", at);
  // Only once the row serves the page: cleared earlier, a request in between is cached as a 404.
  if (a.destination === "hosted") invalidateHosted({ siteId: claimed.siteId });

  await transition(a.draftId, "published", a.by, {
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
    reason: "delivered",
  });

  // SPEC §7: engines are told once which addresses changed; hosted only, never failing delivery.
  if (a.destination === "hosted" && liveUrl !== null) {
    const { announceForDraft } = await import("../destinations/hosted/announce");
    await announceForDraft({ draftId: a.draftId, urls: [...(page.updateOf === undefined ? [] : [page.updateOf]), liveUrl], ...(a.announce === undefined ? {} : { send: a.announce }) });
  }

  return {
    ok: true,
    publicationId: claimed.publicationId,
    ...(liveUrl === null ? {} : { liveUrl }),
    alreadyPublished: false,
  };
}

/** The new page's slug, or its next free number where another draft is live there; `null` where the live pages could not be read. */
async function freeSlug(slug: string, a: { draftId: string; siteId: string; destination: DestinationKind }): Promise<string | null> {
  const live = await liveVersions(a);
  if (live === null) return null;
  const taken = new Set(live.filter((row) => row.draft_id !== a.draftId).map((row) => slugOf(row.live_url)));
  let free = slug;
  for (let n = 2; taken.has(free); n++) free = `${slug}-${n}`;
  return free;
}

/** The page as it goes out: links asked, gone ones removed, and `drafts.meta.linkCheck` written beside the delivered
 *  body, which the hosted page and the draft screen read. Never a reason not to publish. */
async function withLiveLinks(page: RenderedPage, draftId: string, at: Date, ask?: AskAddress): Promise<RenderedPage> {
  if (page.bodyMd.trim() === "") return page;
  try {
    const draft = await dbAdmin().from("drafts").select("site_id").eq("id", draftId).single();
    const siteId = draft.data?.site_id;
    if (typeof siteId !== "string") return page;
    const site = await dbAdmin().from("sites").select("domain").eq("id", siteId).single();
    const domain = site.data?.domain;
    if (typeof domain !== "string" || domain === "") return page;

    const checked = await checkPageLinks({ markdown: page.bodyMd, domain, at, ...(ask === undefined ? {} : { ask }) });
    if (checked.record.links.length === 0) return page;
    // A removed link takes its sentence's source with it, so the sources are matched again for the body that goes out.
    const meta = withCitations({ body_md: checked.markdown, meta: { ...page.meta, linkCheck: checked.record } }).meta;
    const changed = checked.markdown !== page.bodyMd;
    const written = await dbAdmin()
      .from("drafts")
      .update({ meta: meta as unknown as Json, ...(changed ? { body_md: checked.markdown } : {}) })
      .eq("id", draftId);
    if (checked.record.removed.length > 0) {
      console.log(
        JSON.stringify({
          event: "publish_links_removed",
          draftId,
          removed: checked.record.removed.map((link) => ({ url: link.url, kind: link.kind })),
        })
      );
    }
    // The body delivered is the body stored: if the row was not written, the page goes as the row has it.
    return written.error === null ? { ...page, bodyMd: checked.markdown, meta } : page;
  } catch {
    return page;
  }
}

/** One outcome write and one edge for every way a delivery did not land; a retry is the policy's question. */
async function failWith(
  a: PublishArgs,
  publicationId: string,
  attemptNo: number,
  reason: FailureReason,
  at: Date
): Promise<PublishResult> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .update({ delivery_state: "failed" })
    .eq("id", publicationId)
    .neq("delivery_state", "delivered")
    .select("id");
  // Unwritten, or delivered after all: the page stays `publishing`, where the stale sweep settles it as its row says.
  if (error !== null || (data ?? []).length === 0) return { ok: false, reason: "taken" };

  await transition(a.draftId, "failed", a.by, {
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
    reason,
  });

  return { ok: false, reason, attemptNo };
}

interface OutcomeRow {
  id: string;
  live_url: string | null;
}

async function readOutcome(publicationId: string): Promise<OutcomeRow | null> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("id, live_url")
    .eq("id", publicationId)
    .single();
  if (error !== null || data === null) return null;
  return data;
}

/** An existing page's last path segment, how a destination looks it up; `null` for a site root. */
function slugOfUrl(url: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const segments = pathname.split("/").filter((segment) => segment !== "");
  return segments.length === 0 ? null : (segments[segments.length - 1] ?? null);
}

/** What the adapter is handed: the page's facts, no rendering and no sentence. A Write target publishes at its proposed
 *  slug, an Improve target changes the page it named (§7); a fix's `target_ref` is a barrier, not a page to rewrite. */
async function renderedPage(draftId: string): Promise<RenderedPage | null | "unread"> {
  // `.limit(1)`, as `.single()` reports a missing row as an error too.
  const { data: rows, error } = await dbAdmin()
    .from("drafts")
    .select("site_id, title, body_md, meta, opportunities(family, proposed_slug, target_ref)")
    .eq("id", draftId)
    .limit(1);
  if (error !== null || rows === null) return "unread";
  const data = rows[0];
  if (data === undefined) return null;

  const opportunity = data.opportunities ?? null;
  const page = {
    title: data.title!,
    bodyMd: data.body_md ?? "",
    meta: (data.meta ?? {}) as Record<string, unknown>,
  };

  // A fact's correction is a new version of the live page it names, whatever its topic's family (SPEC §7).
  const corrects = (page.meta as { correction?: { at?: unknown } }).correction?.at;
  if (opportunity?.family === "improve" || typeof corrects === "string") {
    const updateOf = typeof corrects === "string" ? corrects : opportunity?.target_ref;
    if (typeof updateOf !== "string" || updateOf.length === 0) return null;
    return { ...page, slug: slugOfUrl(updateOf) ?? "", updateOf };
  }

  const slug = opportunity?.proposed_slug;
  if (typeof slug !== "string" || slug.length === 0) return null;
  return { ...page, slug };
}

/** The delivery, bounded; the caller turns a rejection into retryable `timeout`. The timer is cleared either way. */
function withinDeliveryBound(delivery: Promise<DeliveryResult>): Promise<DeliveryResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error("publish: the delivery exceeded PUBLISH_DELIVER_TIMEOUT_MS")),
      PUBLISH_DELIVER_TIMEOUT_MS
    );
  });
  return Promise.race([delivery, bound]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}
