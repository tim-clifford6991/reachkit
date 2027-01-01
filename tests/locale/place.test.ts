// SPEC §6 (owner D67 of 2026-10-07, issue 1318) — a business that serves
// one area is measured where it serves: how a search says a place, and what
// a home page states of its own.
import { describe, expect, it } from "vitest";
import { areaOf, isLocalSearch, isUnplaced, localSearch, namesPlace, placeOf, placeText, readPlaceSignals, statedPlace, withoutPlace } from "../../src/lib/locale/place.ts";
import { modelInstruction } from "../../src/lib/locale/language/index.ts";

const AUSTIN = { name: "Austin", region: "Texas" };
const DUSSELDORF = { name: "Düsseldorf" };

describe("a local business's searches are the service plus the place", () => {
  it("adds the place to a search the whole country types, and puts it in place of near me", () => {
    expect(localSearch("emergency plumber", AUSTIN)).toBe("emergency plumber austin");
    expect(localSearch("emergency plumber near me", AUSTIN)).toBe("emergency plumber austin");
    expect(localSearch("Bäckerei in der Nähe", DUSSELDORF)).toBe("Bäckerei Düsseldorf");
  });

  it("leaves a search that names the place as it is, however the place is spelled", () => {
    expect(localSearch("plumber austin tx", AUSTIN)).toBe("plumber austin tx");
    expect(namesPlace("bäckerei duesseldorf", DUSSELDORF)).toBe(true);
    expect(namesPlace("bakery dusseldorf altstadt", DUSSELDORF)).toBe(true);
    expect(namesPlace("austintatious plumbing", AUSTIN)).toBe(false);
  });

  it("knows a search asked of a place from one the country asks", () => {
    expect(isLocalSearch("dentist near me", AUSTIN)).toBe(true);
    expect(isLocalSearch("zahnarzt in meiner nähe", DUSSELDORF)).toBe(true);
    expect(isLocalSearch("how to unclog a drain", AUSTIN)).toBe(false);
  });

  it("says the service without its place, which is what a prompt then names", () => {
    expect(withoutPlace("emergency plumber austin tx", AUSTIN)).toBe("emergency plumber");
    expect(withoutPlace("plumber in Austin, Texas", AUSTIN)).toBe("plumber");
    expect(withoutPlace("bäckerei düsseldorf", DUSSELDORF)).toBe("bäckerei");
    expect(withoutPlace("Austin", AUSTIN)).toBe("Austin");
  });
});

describe("what a home page states of where it is", () => {
  const page = (type: string): string =>
    `<script type="application/ld+json">{"@context":"https://schema.org","@type":"${type}","name":"Northside","address":{"@type":"PostalAddress","addressLocality":"Austin","addressRegion":"TX"}}</script>`;

  const readPlace = (html: string) => statedPlace(readPlaceSignals(html));

  it("reads the town of a business that marks itself a local one, and none from a plain organisation's office", () => {
    expect(readPlace(page("Plumber"))).toEqual({ name: "Austin", region: "TX" });
    expect(readPlace(page("Organization"))).toBeNull();
    expect(readPlace("<p>Call us in Austin</p>")).toBeNull();
  });

  it("reads none from an office's address under a plain LocalBusiness, and reads it once the page lists the town as served (issue 1370)", () => {
    expect(readPlace(page("LocalBusiness"))).toBeNull();
    expect(readPlace(page("LocalBusiness").replace('"name":"Northside"', '"name":"Northside","areaServed":["Austin","Round Rock"]'))).toEqual({ name: "Austin", region: "TX" });
  });

  it("reads a stored area defensively: a founder's national answer, a place, and nothing from anything else", () => {
    expect(areaOf({ place: null, by: "founder" })).toEqual({ place: null, by: "founder" });
    expect(areaOf({ place: { name: "Leeds", location: "Leeds,West Yorkshire,England,United Kingdom" }, by: "read", located: true })).toEqual({
      place: { name: "Leeds", location: "Leeds,West Yorkshire,England,United Kingdom" },
      by: "read",
      located: true,
    });
    expect(areaOf({ place: "Leeds" })).toBeNull();
  });
});

it("keeps a typed city without its postcode, and a name with a number or an accent whole", () => {
  const kept = (typed: string) => placeText(placeOf(typed));
  for (const typed of ["SW1A 1AA", "sw1a1aa", "SW1A", "78701", "78701-1234", "D-10115", "K1A 0B6", "D02 AF30"]) expect(kept(typed)).toBe("");
  expect(["10115 Berlin", "D-10115 Berlin", "8001 Zürich", "Leeds LS1 5DL", "Dublin D02 AF30", "Austin, TX 78701", "Austin 78701"].map(kept)).toEqual(["Berlin", "Berlin", "Zürich", "Leeds", "Dublin", "Austin, TX", "Austin"]);
  for (const typed of ["100 Mile House", "Dublin 2", "St. Pölten", "Stoke-on-Trent", "A Coruña", "Newcastle, Tyne and Wear"]) expect(kept(typed)).toBe(typed);
});

describe("what a model is told", () => {
  it("is told the place, and nothing new for a business that sells across the United States", () => {
    expect(modelInstruction({ country: "US", language: "en" })).toBeNull();
    expect(modelInstruction({ country: "US", language: "en", place: { ...AUSTIN, region: "read off the site", location: "Austin,Texas,United States" } })).toContain("serves Austin, Texas and nowhere else");
    expect(modelInstruction({ country: "DE", language: "de", place: DUSSELDORF })).toMatch(/Germany.*serves Düsseldorf/s);
  });
});

it("a town is unplaced only where the stored row says it was looked up and not found", () => {
  const place = { name: "Austin", region: "Round Rock" }, by = "founder";
  const rows = { found: { place: { ...place, location: "Austin,Texas,United States" }, by, located: true }, notFound: { place, by, located: true }, notLookedUp: { place, by }, nationwide: { place: null, by } };
  expect(Object.entries(rows).filter(([, row]) => isUnplaced(areaOf(row)!)).map(([name]) => name)).toEqual(["notFound"]);
});
