// BUILD §9 — `unpublish()`, available as long as the page is published. No publication row is ever
// deleted: the row proves a page was published, `unpublished_at` that it no longer is.
import { dbAdmin } from "@/lib/db";
import { adapterFor as defaultAdapterFor } from "../destinations";
import { invalidateHosted } from "../destinations/hosted/cache";
import { slugOf } from "../destinations/hosted/moved";
import type { GuardDeps } from "../machine";
import { transition } from "../machine";
import type { AnnounceSend } from "../destinations/hosted/announce";
import type { Actor, DestinationAdapter, DestinationKind, UnpublishResult } from "../types";

export interface UnpublishArgs {
  draftId: string;
  /** The publication to take down; without it, the draft's live one. */
  publicationId?: string;
  /** The customer alone: no system job takes a live page down (SPEC §7). */
  by: Extract<Actor, { kind: "customer" }>;
  at?: Date;
  deps?: GuardDeps;
  adapterFor?: (destination: DestinationKind) => DestinationAdapter | null;
  /** How the change is announced (`../destinations/hosted/announce.ts`), injected so a suite answers for the network. */
  announce?: AnnounceSend;
  /** The reason the move is recorded under; `unpublish` unless named, `take_down` for the customer's take-down. */
  reason?: string;
  /** `false` where another version at the same address announces it: one request an address. */
  announceAddress?: boolean;
}

export interface PublicationRow {
  id: string;
  draft_id: string;
  site_id: string;
  destination: string;
  delivery_state: string;
  attempt_no: number;
  claimed_at: string;
  published_at: string | null;
  unpublished_at: string | null;
  live_url: string | null;
  unpublish_outcome: string | null;
  verify_due_at: string | null;
}

/** Exactly the row's fields, so its jsonb columns stay in the database. */
export const PUBLICATION_COLUMNS =
  "id, draft_id, site_id, destination, delivery_state, attempt_no, claimed_at, published_at, unpublished_at, live_url, unpublish_outcome, verify_due_at";

export async function unpublish(a: UnpublishArgs): Promise<UnpublishResult> {
  const at = a.at ?? new Date();
  const resolve = a.adapterFor ?? defaultAdapterFor;

  const row = await readPublication(a.draftId, a.publicationId);
  if (row === null) return { ok: false, reason: "no_destination" };

  const destination = row.destination as DestinationKind;
  const adapter = resolve(destination);
  if (adapter === null) return { ok: false, reason: "no_destination" };

  const result = await adapter.unpublish({ id: row.id, siteId: row.site_id });
  if (!result.ok) return result;

  const written = await dbAdmin()
    .from("publications")
    .update({
      unpublished_at: at.toISOString(),
      unpublish_outcome: result.outcome,
    })
    .eq("id", row.id);
  // Unrecorded, the page is not reported down and the draft stays put: the row is still live, so a later try finishes it.
  if (written.error !== null) return { ok: false, reason: "network" };
  // Only once the row says so: cleared earlier, a request in between is cached as live.
  if (destination === "hosted") invalidateHosted({ siteId: row.site_id, publicationId: row.id });

  await transition(a.draftId, "unpublished", a.by, {
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
    reason: a.reason ?? "unpublish",
  });

  // SPEC §7: the address now answering 410 is announced once so engines drop it; it never blocks the stop.
  if (destination === "hosted" && row.live_url !== null && a.announceAddress !== false) {
    const { announceHosted } = await import("../destinations/hosted/announce");
    await announceHosted({ siteId: row.site_id, urls: [row.live_url], ...(a.announce === undefined ? {} : { send: a.announce }) });
  }

  return result;
}

/** The live versions at `liveUrl`'s slug, newest first, as the edge serves by slug; `null` where they could not be read. */
export async function liveVersionsAt(a: { siteId: string; destination: string; liveUrl: string }): Promise<LiveVersion[] | null> {
  return (await liveVersions(a))?.filter((row) => slugOf(row.live_url) === slugOf(a.liveUrl)) ?? null;
}

type LiveVersion = PublicationRow & { live_url: string; search_reading: unknown };

/** Every live version of the site, newest first; `null` where they could not be read. */
export async function liveVersions(a: { siteId: string; destination: string }): Promise<LiveVersion[] | null> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .select(`${PUBLICATION_COLUMNS}, search_reading`)
    .eq("site_id", a.siteId)
    .eq("destination", a.destination)
    .not("published_at", "is", null)
    .is("unpublished_at", null)
    .order("published_at", { ascending: false });
  if (error !== null || data === null) return null;
  return data.flatMap((row) => (row.live_url === null ? [] : [{ ...row, live_url: row.live_url }]));
}

async function readPublication(draftId: string, publicationId?: string): Promise<PublicationRow | null> {
  const query = dbAdmin().from("publications").select(PUBLICATION_COLUMNS).eq("draft_id", draftId);
  // A draft can hold a failed row beside its live one, so an unnamed read takes the live one.
  const { data, error } = await (publicationId === undefined
    ? query.not("published_at", "is", null).is("unpublished_at", null)
    : query.eq("id", publicationId)
  ).limit(1);
  if (error !== null || data === null) return null;
  const [row] = data;
  return row ?? null;
}
