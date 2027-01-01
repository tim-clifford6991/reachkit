// A search whose top ten is mostly hidden behind Google's redirect still names
// the rivals its resolved rows, local pack and AI overview name: a hidden row
// can leave a business unnamed, never make a named one false.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deriveRivals } from "../../../src/lib/market/rivals/derive.ts";
import type { MarketSerp } from "../../../src/lib/market/views.ts";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

const stored = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures/au-baker-d149c119.json"), "utf8")) as { organic: MarketSerp["organic"] };
const bakeries = ["www.brumbys.com.au", "www.phillippas.com.au"];
const baker: MarketSerp = {
  organic: stored.organic,
  aiOverview: { present: true, referenceDomains: bakeries, referenceUrls: bakeries.map((host) => `https://${host}/`) },
};

describe("a search mostly behind Google's redirect still names the rivals it resolves", () => {
  it("the stored AU baker top ten (d149c119, 3 of 8 resolved) and its overview name the two cited bakeries, never google.com", () => {
    const { rivals, sources } = deriveRivals({ serps: [baker, baker], ownDomain: "bakersdelight.com.au", category: "bread and bakery" });
    expect(rivals.map((rival) => rival.domain)).toEqual(["brumbys.com.au", "phillippas.com.au"]);
    expect(sources).not.toContain("google.com");
  });
});
