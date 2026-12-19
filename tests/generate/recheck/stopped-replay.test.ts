// A page is written from each URL's newest stored read, and a recorded passage is found there.
import "../env";
import { expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { readAllFacts, recordedRead } from "@/lib/generate/pipeline/grounding";

it("each page is read from its newest stored read whichever scan made it, and a stopped row's passage is found there; one gone or switched off is lost", async () => {
  const url = "https://shop.example/pricing", said = "Your pages go live in week 1, and each Monday email shows where they stand.", gone = "A page is written and published for your site every day of the week.";
  const read = (id: string, at: string, page: string, text: string) => ({ fetch: { id, scan_id: id, source: "egress.safeFetch", cache_key: page, created_at: at }, text: { fetch_id: id, scan_id: id, url: page, read_at: at, rendered: false, document: true, text, examples: [], questions: [] } });
  const reads = [read("17-sep", "2026-09-17T08:00:00Z", url, gone), read("30-nov", "2026-11-30T05:02:17Z", url, `Pricing.\n${said}`), read("1-dec", "2026-12-01T17:10:00Z", "https://shop.example/blog", "Other words.")];
  db.seed("scans", reads.map(({ fetch }) => ({ id: fetch.id, site_id: fetch.id === "17-sep" ? null : "s-two", domain: "shop.example", tier: fetch.id === "17-sep" ? "free" : "paid" })));
  db.seed("fetches", reads.map((each) => each.fetch));
  db.seed("fetch_text", reads.map((each) => each.text));
  const asWritten = { siteId: "s-two", scanId: "1-dec" }; // the latest report's scan, which did not read /pricing
  expect((await readAllFacts(asWritten)).map(({ fact }) => [fact.passage, fact.readAt])).toEqual([[said, new Date("2026-11-30T05:02:17Z")]]);
  expect(await recordedRead("s-two", { passage: said, url })).toEqual({ fact: { url, passage: said, readAt: new Date("2026-11-30T05:02:17Z") }, sourceText: `Pricing.\n${said}` });
  expect(await recordedRead("s-two", { passage: gone, url })).toBeUndefined();
  db.seed("site_profile_edits", [{ site_id: "s-two", removed: {}, added: {}, job: null, seen: {}, facts_off: [said], answers: null }]);
  expect(await recordedRead("s-two", { passage: said, url })).toBeUndefined();
});
