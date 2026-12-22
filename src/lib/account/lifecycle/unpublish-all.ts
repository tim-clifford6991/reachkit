// BUILD §4.7, §9 — unpublish everything, and publishing stays off.
//
// REQ-079 criterion 4: a page live at a destination ReachKit serves is no
// longer served. An unpublish that did not complete leaves the page live, so
// it goes into `stillLive` and never vanishes from both counters.
//
// **The switch goes off after the loop, never before.** A failure mid-loop
// then leaves the switch untouched and the retry converges; unpublishing is
// idempotent per publication (§9), so a second run takes nothing down
// twice. And this module contains no write of `true` to
// `publishing_enabled` — only the customer's own Settings toggle turns
// publishing back on (REQ-079 c5), and
// `tests/account/lifecycle/publishing-stays-off.test.ts` is what holds that
// true across this directory, `src/lib/publish/**` and `src/jobs/**`.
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
  /** c5 — and it stays off until the customer switches it on themselves. */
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
}): Promise<UnpublishAll> {
  const store = lifecycleStore();
  const live = await store.livePublications(a.siteId);
  if (!live.ok) return { ok: false, reason: "store" };

  const destinations = await store.destinations(a.siteId);
  const destinationIds = new Map(
    (destinations.ok ? destinations.destinations : []).map((row) => [row.kind, row.id])
  );

  const by = { kind: "customer", userId: a.userId } as const;
  let takenDown = 0;
  const stillLiveRows: LivePublicationRow[] = [];

  for (const row of live.publications) {
    const result = await unpublish({
      draftId: row.draft_id,
      by,
      ...(a.now === undefined ? {} : { at: a.now }),
    });
    if (result.ok) takenDown += 1;
    else stillLiveRows.push(row);
  }

  // After the loop, so a failure part-way leaves the switch where it was and
  // the retry converges.
  await setPublishing(a.siteId, false, by);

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
