// SPEC §7 (2026-10-11, issue 1397) — the note on how a page was made: its
// number is the draft row's, and a row that cannot give it gives
// no note.
import { describe, expect, it } from "vitest";
import { madeCounts } from "@/lib/publish/render/made-counts";

const ON_SITE = [
  { passage: "Open from 7", url: "https://cafe.example/hours" },
  { passage: "Beans roasted weekly", url: "https://www.cafe.example/about" },
  { passage: "Order ahead", url: "https://shop.cafe.example/order" },
];

describe("the number is the row's own", () => {
  it("counts the facts read from the site itself that the page states, never those of a page it only links (production, 31 Dec)", () => {
    const meta = {
      factsUsed: [...ON_SITE, { passage: "Scored 61", url: "https://reachkit.app/scan/cafe.example" }, "an older bare passage"],
    };
    expect(madeCounts(meta, "cafe.example", "We scored 61. The café is open from 7.\n\n- Order ahead online. [Our story](https://www.cafe.example/about)")).toEqual({ facts: 2 });
  });

  it("a row with no fact from the site gives no note", () => {
    expect(madeCounts(null, "cafe.example", "")).toBeNull();
    expect(madeCounts({ factsUsed: [{ passage: "x", url: "https://rival.example/pricing" }] }, "cafe.example", "x")).toBeNull();
  });
});
