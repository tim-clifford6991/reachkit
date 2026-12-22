// SPEC §7 (2026-10-11, issue 1397) — the note on how a page was made: its
// two numbers are the draft row's, and a row that cannot give them gives
// no note.
import { describe, expect, it } from "vitest";
import { madeCounts } from "@/lib/publish/render/made";

const ON_SITE = [
  { passage: "Open from 7", url: "https://cafe.example/hours" },
  { passage: "Beans roasted weekly", url: "https://www.cafe.example/about" },
  { passage: "Order ahead", url: "https://shop.cafe.example/order" },
];

describe("the numbers are the row's own", () => {
  it("counts the facts read from the site itself, and reads the rule count stored beside them", () => {
    const meta = {
      factsUsed: [...ON_SITE, { passage: "Scored 61", url: "https://reachkit.app/scan/cafe.example" }, "an older bare passage"],
      rulesChecked: 17,
    };
    expect(madeCounts(meta, "cafe.example")).toEqual({ facts: 3, rules: 17 });
  });

  it("a row written before the rule count was stored gives no note, not today's count", () => {
    expect(madeCounts({ factsUsed: ON_SITE }, "cafe.example")).toBeNull();
    expect(madeCounts({ factsUsed: ON_SITE, rulesChecked: "19" }, "cafe.example")).toBeNull();
  });

  it("a row with no fact from the site gives no note", () => {
    expect(madeCounts(null, "cafe.example")).toBeNull();
    expect(madeCounts({ rulesChecked: 19 }, "cafe.example")).toBeNull();
    expect(madeCounts({ factsUsed: [{ passage: "x", url: "https://rival.example/pricing" }] }, "cafe.example")).toBeNull();
  });
});
