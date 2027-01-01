// SPEC §6 (2026-10-09, issue 1365) — rivals are chosen from who the pass
// saw: the products on its measured first pages take the first places, and
// one it saw nowhere comes after every one it saw.
import "../../generate/env.ts";
import { describe, expect, it } from "vitest";
import { boundEvidence } from "@/lib/market/infer/evidence";
import { chooseRivals, type Seen } from "@/lib/market/infer/presence";
import type { RivalConclusion } from "@/lib/market/infer/types";

function rival(name: string, volume: number, over: Partial<RivalConclusion> = {}): RivalConclusion {
  return { domain: `${name.toLowerCase()}.com`, name, basis: "same_job", reason: "", volume, ...over };
}

const seen = (rows: Record<string, [firstPage: number, named: number]>): Map<string, Seen> =>
  new Map(Object.entries(rows).map(([name, [firstPage, named]]) => [`${name.toLowerCase()}.com`, { firstPage, named }]));

const names = (rivals: readonly RivalConclusion[]): string[] => rivals.map((r) => r.name);

describe("the pages a market is read from", () => {
  it("puts a German plumber's services and prices before the rest, and leaves out legal and vacancy pages", () => {
    const paths = ["impressum", "datenschutz", "agb", "karriere", "aktuelles", "rohrreinigung", "leistungen", "preise", "ueber-uns", ""];
    const pages = paths.map((path) => ({ url: `https://klempner.example/${path}`, title: path, text: path }));
    const bounded = boundEvidence({
      domain: "klempner.example", siteName: null, headline: null, measuredUnder: null, pages,
      answers: [], ownSearches: [], topTens: [],
    });
    expect(bounded.pages.map((page) => page.title)).toEqual(["", "preise", "leistungen", "ueber-uns", "rohrreinigung", "aktuelles"]);
  });
});

describe("what a pass wants", () => {
  // In D50's order, as `byDemand` hands them over.
  const FRESH = [
    rival("Famous", 6600),
    rival("Known", 2400),
    rival("Recalled", 900),
    rival("Quiet", 300),
    rival("Holder", 0),
    rival("Ranker", 0),
    rival("Third", 0),
  ];

  it("gives the first places to the products that hold the most first pages, whatever their brand", () => {
    const wanted = chooseRivals({
      fresh: FRESH,
      seen: seen({ Famous: [0, 6], Known: [0, 2], Quiet: [0, 1], Holder: [4, 0], Ranker: [2, 1], Third: [1, 0] }),
    });
    // Two such places, not three: the rest is still the market's known names.
    expect(names(wanted)).toEqual(["Holder", "Ranker", "Famous", "Known", "Quiet"]);
  });
});
