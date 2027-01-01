// tests/market/questions/well-formed.test.ts — issue 1314.
//
// A search nobody would type as it stands is never measured and never
// planned. Every search here is one the customer panel's passes measured or
// planned, for a bakery, an accountant, a shop and a plumber.
import { describe, expect, it } from "vitest";
import { malformedSearch } from "@/lib/market/questions/well-formed";
import { slugify } from "@/lib/opportunities/derive/candidate";

// The names and search names are the ones the panel's passes stored.
const ABC = { name: "ABC Home & Commercial Services", domain: "abcplumbingaustin.com", searchNames: ["abc home & commercial services", "abc plumbing austin"] };

describe("what is not a search", () => {
  it("a phrase said twice, a comparison with one side, a web address, and a rival called by its domain", () => {
    expect(malformedSearch("best bakery near me near me")).toBe("repeated_phrase");
    expect(malformedSearch("chartered accountant vs")).toBe("empty_comparison");
    expect(malformedSearch("temporarytattoos.com alternatives")).toBe("web_address");
    expect(malformedSearch("abcplumbingaustin alternatives", [ABC])).toBe("domain_for_name");
  });
});

describe("a letter outside ASCII is written in ASCII in a slug, never dropped", () => {
  it("keeps the word whole", () => {
    expect(slugify("zuni café vs quince")).toBe("zuni-cafe-vs-quince");
    expect(slugify("Bäckerei Hohe Straße")).toBe("backerei-hohe-strasse");
  });
});

describe("issue 1449 — a directory's padded name, and near with nothing it is near", () => {
  it("is not a search", () => {
    expect(malformedSearch("a a a plumbing services")).toBe("padded_name");
    expect(malformedSearch("aaa plumbers austin")).toBe("padded_name");
    expect(malformedSearch("near coffee shop")).toBe("dangling_near");
    expect(malformedSearch("coffee shop near")).toBe("dangling_near");
  });
});
