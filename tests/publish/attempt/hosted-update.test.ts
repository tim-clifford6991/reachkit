// tests/publish/attempt/hosted-update.test.ts — issue 781, SPEC §7.
//
// A hosted site's update, through the real `publish()` and the real hosted
// address: an Improve of a page ReachKit published on
// the host is delivered as a new version at the same address, and the edge
// serves that version in the old one's place; an Improve of a page outside
// ReachKit is refused. Only the database is doubled.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
vi.mock("next/cache", () => ({ revalidateTag: () => undefined }));

import { slugify } from "@/lib/opportunities/derive/candidate";
import { ownLivePages } from "@/lib/opportunities/refresh";
import { publish } from "@/lib/publish/attempt";
import { deliverApproved } from "@/lib/publish/attempt/deliver";
import { takeDown } from "@/lib/publish/attempt/take-down";
import { livePageBySlug, livePagesForSite } from "@/lib/publish/destinations/hosted";
import type { GuardDeps } from "@/lib/publish/machine";
import type { Actor } from "@/lib/publish/types";

const SYSTEM: Actor = { kind: "system", job: "publish/execute" };
const AT = new Date(Date.UTC(2026, 8, 17, 9, 0, 0));
const OWN_PAGE = "https://blog.example.com/onboarding-checklist";

function openDeps(): GuardDeps {
  return {
    claimRecheckOutstanding: async () => false,
    outstandingMatch: async () => null,
    reachKitStopped: async () => false,
    isPublishingOn: async () => true,
    hasCeilingRoom: async () => true,
    destinationWorking: async () => true,
    rule: { becomesPublishable: () => true },
  };
}

const DRAFT: Row = {
  site_id: "s1",
  transitions: [],
  hard_rules_passed: true,
  publishable_since: null,
  veto_deadline: null,
  meta: {},
};

function seed(targetRef: string): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [
    { id: "s1", domain: "example.com", veto_hours: 24, publishing_enabled: true, timezone: "UTC" },
  ]);
  db.seed("destinations", [
    { id: "dest-1", site_id: "s1", kind: "hosted", hostname: "blog.example.com", health: "ok", deleted_at: null },
  ]);
  db.seed("scans", [{ id: "scan-1", created_at: "2026-09-10T00:00:00.000Z" }]);
  db.seed("opportunities", [
    { id: "o0", scan_id: "scan-1", family: "write", target_query: "onboarding checklist", proposed_slug: "onboarding-checklist", target_ref: "onboarding-checklist" },
    { id: "o1", scan_id: "scan-1", family: "improve", target_query: "onboarding checklist", proposed_slug: null, target_ref: targetRef },
  ]);
  db.seed("drafts", [
    { ...DRAFT, id: "d0", opportunity_id: "o0", state: "published", title: "The checklist", body_md: "# The checklist" },
    { ...DRAFT, id: "d1", opportunity_id: "o1", state: "approved", title: "The checklist, answered", body_md: "# The checklist, answered" },
  ]);
  db.seed("publications", [
    {
      id: "pub-0",
      draft_id: "d0",
      site_id: "s1",
      destination: "hosted",
      delivery_state: "delivered",
      attempt_no: 1,
      live_url: OWN_PAGE,
      published_at: "2026-09-12T09:00:00.000Z",
      unpublished_at: null,
    },
  ]);
}

async function publishUpdate(): Promise<Awaited<ReturnType<typeof publish>>> {
  return publish({ draftId: "d1", destination: "hosted", by: SYSTEM, at: AT, deps: openDeps() });
}

describe("a hosted site updates a page ReachKit published there", () => {
  beforeEach(() => seed(OWN_PAGE));

  it("is delivered as a new version at the same address", async () => {
    const result = await publishUpdate();

    expect(result).toMatchObject({ ok: true, liveUrl: OWN_PAGE, alreadyPublished: false });
    const update = db.rows("publications").find((row) => row.draft_id === "d1");
    expect(update).toMatchObject({ delivery_state: "delivered", live_url: OWN_PAGE });
  });

  it("the edge serves the new version at that address, and lists the page once", async () => {
    await publishUpdate();

    expect((await livePageBySlug("s1", "onboarding-checklist", "blog.example.com"))?.page.title).toBe("The Checklist, Answered");
    expect((await livePagesForSite("s1", "blog.example.com")).map((page) => page.slug)).toEqual(["onboarding-checklist"]);
  });

  it("replaces the version before it: one live row at the address, which a read counts on and which keeps its reading", async () => {
    db.rows("publications")[0]!.search_reading = { at: "2026-09-14T00:00:00.000Z" };
    await publishUpdate();

    const update = db.rows("publications").find((row) => row.draft_id === "d1")!;
    expect(db.rows("publications").filter((row) => row.unpublished_at == null).map((row) => row.id)).toEqual([update.id]);
    expect(db.rows("publications").find((row) => row.id === "pub-0")).toMatchObject({ unpublished_at: AT.toISOString(), unpublish_outcome: "replaced" });
    expect(update.search_reading).toEqual({ at: "2026-09-14T00:00:00.000Z" });
    expect((await livePagesForSite("s1", "blog.example.com"))[0]?.firstPublishedAt).toEqual(new Date("2026-09-12T09:00:00.000Z"));
  });
});

describe("two searches that share one slug", () => {
  const liveAt = () => db.rows("publications").filter((row) => row.unpublished_at == null).map((row) => [row.draft_id, row.live_url]);
  /** The page waiting to go out, as the topic and meta given. */
  function seedNew(topic: Row, meta: Row = {}): void {
    seed(OWN_PAGE);
    Object.assign(db.rows("opportunities")[1]!, { family: "write", target_ref: "x", proposed_slug: slugify("Onboarding checklist++"), ...topic });
    db.rows("drafts")[1]!.meta = meta;
  }

  it("a new page takes the next free address, and the live one stays", async () => {
    seedNew({});
    expect(await publishUpdate()).toMatchObject({ ok: true, liveUrl: `${OWN_PAGE}-2` });
    expect(liveAt()).toEqual([["d0", OWN_PAGE], ["d1", `${OWN_PAGE}-2`]]);
  });

  it.each([
    ["a correction", {}, { correction: { at: OWN_PAGE, from: "d0" } }],
    ["a link", {}, { correction: { at: OWN_PAGE, from: "d0", link: "https://blog.example.com/b" } }],
    ["a customer's edit", { family: "improve", proposed_slug: null, target_ref: OWN_PAGE }, { first_edited_at: "2026-09-16T00:00:00.000Z" }],
  ])("%s still replaces the live version", async (_what, topic, meta) => {
    seedNew(topic, meta);
    expect(await publishUpdate()).toMatchObject({ ok: true, liveUrl: OWN_PAGE });
    expect(liveAt()).toEqual([["d1", OWN_PAGE]]);
  });

  it("a retry keeps its address, its own row left out", async () => {
    seedNew({ proposed_slug: "pricing" });
    db.rows("drafts")[1]!.state = "failed";
    const own = { ...db.rows("publications")[0], id: "pub-1", draft_id: "d1", delivery_state: "failed", live_url: "https://blog.example.com/pricing" };
    db.seed("publications", [...db.rows("publications"), own]);
    expect(await publishUpdate()).toMatchObject({ ok: true, liveUrl: "https://blog.example.com/pricing" });
    expect(liveAt()).toHaveLength(2);
  });
});

describe("the list of live pages we wrote, after an update publishes", () => {
  it("keeps our page at its new version until the customer takes it down, and never holds a page of theirs", async () => {
    seed(OWN_PAGE);
    for (const row of db.rows("opportunities")) row.evidence = { family: row.family, shortfall: { kind: "due", cause: "link" } };
    await publishUpdate();
    expect((await ownLivePages("s1")).map((page) => [page.url, page.row.id, page.markdown])).toEqual([[OWN_PAGE, "o1", "# The checklist, answered"]]);
    db.rows("opportunities")[0]!.family = "improve";
    expect(await ownLivePages("s1")).toEqual([]);
    db.rows("opportunities")[0]!.family = "write";
    expect(await takeDown({ draftId: "d1", userId: "u1", deps: { announce: async () => ({ ok: true, status: 200 }) as never } })).toEqual({ ok: true });
    expect(await ownLivePages("s1")).toEqual([]);
  });
});

describe("a hosted site cannot update a page outside ReachKit", () => {
  for (const [why, url] of [
    ["the customer's own site", "https://example.com/onboarding-checklist"],
    ["an address on the host that serves nothing", "https://blog.example.com/never-published"],
  ] as const) {
    it(`refuses ${why} and ends the page, and publishes nothing beside it`, async () => {
      seed(url);

      const result = await deliverApproved({ draftId: "d1", destinationId: "dest-1", at: AT, deps: openDeps() });

      expect(result).toMatchObject({ kind: "failed", reason: "page_refused" });
      expect(db.rows("drafts")[1]).toMatchObject({ state: "skipped", transitions: expect.arrayContaining([expect.objectContaining({ to: "skipped", reason: "step_failed:page_refused" })]) });
      expect((await livePagesForSite("s1", "blog.example.com")).map((page) => page.title)).toEqual(["The Checklist"]);
    });
  }
});

describe("the blog's list read", () => {
  beforeEach(() => seed(OWN_PAGE));

  it("draws the business's own name as it spells it, in a See also line too, and leaves a title its customer typed", async () => {
    const [first] = db.rows("drafts"), [live] = db.rows("publications");
    db.seed("site_profiles", [{ domain: "example.com", site_name: "ExAmple" }]);
    Object.assign(first!, { title: "Example vs Acme", meta: { heading: "Example vs Acme" } });
    db.seed("drafts", [first!, { ...first!, id: "d2", title: "Why Example", body_md: "See also:\n\n- [Example vs Acme](https://blog.example.com/onboarding-checklist)", meta: { first_edited_at: "2026-09-16T00:00:00.000Z" } }]);
    db.seed("publications", [live!, { ...live!, id: "pub-2", draft_id: "d2", live_url: "https://blog.example.com/why" }]);
    const why = await livePageBySlug("s1", "why", "blog.example.com");
    expect([why?.page.title, why?.others[0]?.title, why?.others[0]?.heading]).toEqual(["Why Example", "ExAmple vs Acme", "ExAmple vs Acme"]);
    expect(why?.page.bodyMd).toContain("[ExAmple vs Acme](");
  });

  it("throws on a failed read, never an empty blog", async () => {
    db.unreadable.add("publications");
    await expect(livePagesForSite("s1", "blog.example.com")).rejects.toThrow();
  });

  it("keeps the oldest live page past 1,000 rows, and dates it by when it first went live", async () => {
    db.rows("drafts")[0]!.meta = { datedAs: "2026-12-18T10:00:00.000Z" };
    db.seed("publications", [...db.rows("publications"), ...Array.from({ length: 1000 }, (_, n) => ({ ...db.rows("publications")[0], id: `p${n}`, live_url: `${OWN_PAGE}-${n}`, published_at: "2026-12-01T00:00:00.000Z" }))]);
    const oldest = (await livePagesForSite("s1", "blog.example.com")).find((page) => page.slug === "onboarding-checklist");
    expect([oldest?.firstPublishedAt, oldest?.publishedAt]).toEqual([new Date("2026-09-12T09:00:00.000Z"), new Date("2026-12-18T10:00:00.000Z")]);
  });
});
