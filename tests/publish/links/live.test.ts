// tests/publish/links/live.test.ts — SPEC §7 (2026-10-10, issue 1391): the
// page that goes out links no address that answered gone.
import { describe, expect, it, vi } from "vitest";
import { checkPageLinks, type AskAddress } from "@/lib/publish/links/live";
import { pack } from "../../generate/fixtures";
import { LIVE_DESCRIPTION, LIVE_DRAFT, LIVE_TITLE, LOCAL_SITE as SITE, SAAS_HOSTED, USER_ID, liveBody, seedWorld } from "../../generate/live-edit-world";
import { fakeDb, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const AT = new Date("2026-10-10T09:00:00.000Z");
const BODY = [
  "## What does it cost?",
  "",
  "Plans are on [our pricing page](https://example.com/pricing). Rival A charges [$99 a month](https://rival-a.example/pricing). It also has a free tier.",
  "",
  "| Product | Price |",
  "| --- | --- |",
  "| Us | [€49](https://example.com/pricing) |",
  "| Rival A | [$99](https://rival-a.example/pricing) |",
  "",
  "- [Our old guide](https://content.example.com/old-guide)",
  "- [Features](https://example.com/features)",
  "",
  "## Sources",
  "",
  "- [Rival A pricing](https://rival-a.example/pricing), read 9 October 2026",
  "",
].join("\n");

function answering(statuses: Record<string, number | null>): AskAddress {
  return async (url) => {
    if (statuses[url] === null) throw new Error("timeout");
    return { status: statuses[url] ?? 200 };
  };
}

describe("the live check at publish", () => {
  it("a page whose links all answer goes out as written, each recorded live", async () => {
    const checked = await checkPageLinks({ markdown: BODY, domain: "example.com", at: AT, ask: answering({}) });
    expect(checked.markdown).toBe(BODY);
    expect(checked.record.removed).toEqual([]);
    expect(checked.record.links.map((link) => link.status)).toEqual(["live", "live", "live", "live"]);
  });

  it("a gone page of the customer's is unwrapped — the sentence stays — and a listed one leaves its line", async () => {
    const checked = await checkPageLinks({
      markdown: BODY,
      domain: "example.com",
      at: AT,
      ask: answering({ "https://example.com/pricing": 404, "https://content.example.com/old-guide": 410 }),
    });
    expect(checked.markdown).toContain("Plans are on our pricing page. Rival A charges");
    expect(checked.markdown).toContain("| Us | €49 |");
    expect(checked.markdown).not.toContain("old guide");
    expect(checked.markdown).toContain("- [Features](https://example.com/features)");
    expect(checked.record.removed.map((link) => link.kind)).toEqual(["site", "site", "site"]);
  });

  it("a gone source takes its claim with it: the sentence, the table row and the sources entry", async () => {
    const checked = await checkPageLinks({
      markdown: BODY,
      domain: "example.com",
      at: AT,
      ask: answering({ "https://rival-a.example/pricing": 404 }),
    });
    expect(checked.markdown).not.toContain("rival-a.example");
    expect(checked.markdown).not.toContain("$99");
    expect(checked.markdown).toContain("Plans are on [our pricing page](https://example.com/pricing). It also has a free tier.");
    expect(checked.markdown).toContain("| Us | [€49](https://example.com/pricing) |");
    expect(checked.markdown).not.toContain("## Sources");
    expect(checked.record.removed.every((link) => link.kind === "source")).toBe(true);
  });

  it("a section whose only sentence cited a gone source goes with its heading, and its neighbours stay", async () => {
    const gone = "Rival A charges [$99](https://rival-a.example/pricing).";
    const markdown = `## A\n\nKept.\n\n## B\n\n:::answer\n${gone}\n:::\n\n### B1\n\n${gone}\n\n## C\n\nKept too.\n`;
    const checked = await checkPageLinks({ markdown, domain: "example.com", at: AT, ask: answering({ "https://rival-a.example/pricing": 404 }) });
    expect(checked.markdown).toBe("## A\n\nKept.\n\n## C\n\nKept too.\n");
  });

  it("a timeout, a bot wall and a server error are not gone: the link stays, recorded unchecked", async () => {
    const checked = await checkPageLinks({
      markdown: BODY,
      domain: "example.com",
      at: AT,
      ask: answering({ "https://rival-a.example/pricing": 403, "https://example.com/pricing": null, "https://example.com/features": 503 }),
    });
    expect(checked.markdown).toBe(BODY);
    expect(checked.record.links.filter((link) => link.status === "unchecked")).toHaveLength(3);
  });
});

// The weekly link step's duplicate-run case (PROCESS rule 6): run twice for one site and pass, it writes one version.
describe("a live page's gone link, unwrapped by the weekly pass", () => {
  it.each(["", "www."])("run twice for one pass, it writes one version, and the second run finds it waiting: opens on '%s'", async (name) => {
    const [since, now, gone] = [new Date("2026-12-21T06:00:00.000Z"), new Date("2026-12-21T07:00:00.000Z"), `https://${name}${SITE.domain}/old-prices`], opened = `https://${name}${SITE.domain}/`;
    seedWorld(db, SITE);
    const live = db.rows("drafts").find((row) => row.id === LIVE_DRAFT)!;
    Object.assign(live, { body_md: `${liveBody(SITE)}\n\nOur [old price list](${gone}) has the rest.`, meta: { ...(live.meta as Row), pack: pack() } });
    const home = { url: `https://${SITE.domain}/`, title: "Riverside Plumbing", h1: "Riverside Plumbing", purpose: "home" };
    db.seed("site_profiles", [{ domain: SITE.domain, site_name: null, products: [], claims: [], voice: null, inventory: [home], pages_read: 1, refreshed_at: now.toISOString(), logo_type: null }]);
    db.seed("fetches", [{ source: "egress.safeFetch", cache_key: `https://${SITE.domain}/`, created_at: now.toISOString(), payload: { url: opened, ...(name === "" ? {} : { openedAt: opened }) } }]);
    const { unlinkGonePages } = await import("@/lib/generate/unlink-gone");
    const run = () => unlinkGonePages({ siteId: SITE.siteId, domain: SITE.domain, since, now, ask: async (url) => ({ status: url === gone ? 404 : url.startsWith(opened) ? 200 : null }) });
    const [first, second] = [await run(), await run()], versions = db.rows("drafts").filter((row) => row.id !== LIVE_DRAFT);
    expect([first.length, second, versions.map((row) => [row.state, String(row.body_md).endsWith("Our old price list has the rest.")])]).toEqual([1, [], [["in_review", true]]]);
  }, 60_000);
});

it("a home page link follows the newest read that opened, in whatever order the reads come back, and is the bare address where they can't be read", async () => {
  const { openedHome } = await import("@/lib/site-address");
  const read = (id: string, day: number, payload: Row) => ({ id, source: "egress.safeFetch", cache_key: "https://example.com/", created_at: `2026-12-0${day}T00:00:00.000Z`, payload });
  db.seed("fetches", [read("old", 1, { url: "http://example.com/", openedAt: "http://example.com/" }), read("down", 3, { refusal: "timeout" }), read("new", 2, { url: "https://www.example.com/", openedAt: "https://www.example.com/" })]);
  expect(await openedHome("example.com")).toBe("https://www.example.com/");
  const client = db.client as { from: (table: string) => unknown }, from = client.from.bind(client), log = vi.spyOn(console, "log").mockImplementation(() => {});
  const failing = { select: () => ({ in: () => ({ limit: async () => ({ data: null, error: { message: "down" } }) }) }) };
  const reads = vi.spyOn(client, "from").mockImplementationOnce(from).mockImplementationOnce(() => failing);
  expect([await openedHome("example.com"), reads.mock.calls.length, log.mock.calls.flat()]).toEqual(["https://example.com/", 2, [JSON.stringify({ event: "opened_home_unread", because: "down" })]]);
  vi.restoreAllMocks();
});

describe("an emptied title in the editor", () => {
  it.each([SITE, SAAS_HOSTED])("leaves the stored title as it was and keeps the other words: $kind", async (site) => {
    seedWorld(db, site);
    const { startLiveEdit } = await import("@/lib/generate/edit-live");
    const { saveDraftEdit } = await import("@/lib/generate/edit");
    const words = { siteId: site.siteId, title: "  ", bodyMd: liveBody(site), description: LIVE_DESCRIPTION };
    const live = { ...words, userId: USER_ID, liveDraftId: LIVE_DRAFT };
    expect(await startLiveEdit(live)).toEqual({ ok: true, changed: false });
    const made = await startLiveEdit({ ...live, bodyMd: `${words.bodyMd}\n\nOne more line.` });
    if (!made.ok || !made.changed) throw new Error(JSON.stringify(made));
    await saveDraftEdit({ ...words, title: "", draftId: made.draftId, bodyMd: "My own words." });
    expect(db.rows("drafts").map((row) => [row.title, row.body_md])).toEqual([[LIVE_TITLE, words.bodyMd], [LIVE_TITLE, "My own words."]]);
  }, 60_000);
});

describe("a live page whose source sentence left the customer's site", () => {
  it("waits while it still says that sentence, and goes out once it and an answer are corrected", async () => {
    seedWorld(db, SITE);
    const live = db.rows("drafts").find((row) => row.id === LIVE_DRAFT)!, faq = [{ question: "What does it cost?", answer: "It is a flat monthly fee." }];
    Object.assign(live, { meta: { ...(live.meta as Row), faq } });
    const { startLiveEdit } = await import("@/lib/generate/edit-live");
    const { saveDraftEdit } = await import("@/lib/generate/edit");
    const words = { siteId: SITE.siteId, title: LIVE_TITLE, bodyMd: liveBody(SITE), description: LIVE_DESCRIPTION, faq: [{ ...faq[0]!, answer: "It is a yearly fee." }] };
    const made = await startLiveEdit({ ...words, userId: USER_ID, liveDraftId: LIVE_DRAFT });
    if (!made.ok || !made.changed) throw new Error(JSON.stringify(made));
    const saved = await saveDraftEdit({ ...words, draftId: made.draftId, bodyMd: words.bodyMd.replaceAll("25 seats", "every seat") });
    expect([made.passed, saved.ok && saved.passed]).toEqual([false, true]);
    expect((db.rows("drafts").at(-1)!.meta as Row).faq).toEqual(words.faq);
  }, 60_000);
});
