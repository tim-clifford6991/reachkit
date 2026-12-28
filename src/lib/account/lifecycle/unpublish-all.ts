// BUILD §4.7, §9 — unpublish everything, and publishing stays off.
//
// A page live at a destination ReachKit serves is no longer served. An unpublish that did not
// complete leaves the page live, so it goes into `stillLive` and never vanishes from both counters.
//
// **The switch goes off before the live pages are read**, so no page due during the loop goes live
// behind it. Unpublishing is idempotent per publication (§9), so a retry after a failure part-way
// converges. And this module contains no write of `true` to `publishing_enabled` — only the
// customer's own Settings toggle turns publishing back on, and
// `tests/account/lifecycle/publishing-stays-off.test.ts` is what holds that true across this
// directory, `src/lib/publish/**` and `src/jobs/**`.
import { unpublish } from "@/lib/publish/attempt/unpublish";
import { setPublishing } from "@/lib/publish/switch";
import { lifecycleStore, type LivePublicationRow } from "./store";

export interface StillLiveDestination {
  readonly destinationId: string;
  readonly kind: string;
  readonly liveUrls: readonly string[];
}

export interface UnpublishAllResult {
  readonly takenDown: number;
  readonly stillLive: readonly StillLiveDestination[];
  /** It stays off until the customer switches it on themselves. */
  readonly publishingSwitchedOff: true;
  readonly lineKey: "danger.some-still-live" | "danger.all-taken-down";
}

export type UnpublishAll =
  | { ok: true; result: UnpublishAllResult }
  | { ok: false; reason: "store" };

function groupStillLive(
  rows: readonly LivePublicationRow[],
  destinationIds: ReadonlyMap<string, string>
): StillLiveDestination[] {
  const byKind = new Map<string, string[]>();
  for (const row of rows) {
    const urls = byKind.get(row.destination);
    const url = row.live_url;
    if (urls === undefined) byKind.set(row.destination, url === null ? [] : [url]);
    else if (url !== null) urls.push(url);
  }
  return [...byKind.entries()].map(([kind, liveUrls]) => ({
    // A destination row that has already gone leaves the kind as the only
    // name there is. It is never invented and never blank.
    destinationId: destinationIds.get(kind) ?? kind,
    kind,
    liveUrls,
  }));
}

export async function unpublishEverything(a: {
  siteId: string;
  userId: string;
  now?: Date;
  /** Why, where the account itself is going. */
  reason?: string;
}): Promise<UnpublishAll> {
  const store = lifecycleStore();
  const by = { kind: "customer", userId: a.userId } as const;
  await setPublishing(a.siteId, false);

  const live = await store.livePublications(a.siteId);
  if (!live.ok) return { ok: false, reason: "store" };

  const destinations = await store.destinations(a.siteId);
  const destinationIds = new Map(
    (destinations.ok ? destinations.destinations : []).map((row) => [row.kind, row.id])
  );

  let takenDown = 0;
  const stillLiveRows: LivePublicationRow[] = [];

  for (const row of live.publications) {
    const result = await unpublish({
      draftId: row.draft_id,
      by,
      ...(a.now === undefined ? {} : { at: a.now }),
      ...(a.reason === undefined ? {} : { reason: a.reason }),
    });
    if (result.ok) takenDown += 1;
    else stillLiveRows.push(row);
  }

  const stillLive = groupStillLive(stillLiveRows, destinationIds);
  return {
    ok: true,
    result: {
      takenDown,
      stillLive,
      publishingSwitchedOff: true,
      lineKey: stillLive.length === 0 ? "danger.all-taken-down" : "danger.some-still-live",
    },
  };
}
