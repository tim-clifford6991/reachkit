// tests/market/questions/offerings.test.ts — issue 1454: a business that
// sells several lines is read as several lines and measured across them.
import "../../generate/env.ts";
import { describe, expect, it } from "vitest";
import { normaliseProfile } from "../../../src/lib/market/questions/profile.ts";
import { offeringSeeds } from "../../../src/lib/market/questions/offerings.ts";

const ANSWER = {
  category: "coffee shop",
  job: "serve coffee and breakfast",
  offeringType: "café",
  audienceTerms: ["commuters", "students"],
  namedRivals: [],
  vocabulary: ["espresso"],
  brandTokens: ["Layne's"],
  town: "Leeds",
};

describe("the profile names every line the business sells", () => {
  it("issue 1480: software keeps no town, whatever reach the model gave", () => {
    expect(normaliseProfile({ ...ANSWER, category: "sales CRM software", town: "Austin, Texas", kind: "software" }).town).toBe("");
    expect(normaliseProfile({ ...ANSWER, category: "sales CRM software", town: "Austin, Texas", kind: "software", reach: "local" }).town).toBe("");
  });
});

describe("selection spreads the searches across the lines", () => {
  it("a line that is the first worded again is bought no seed; a line that shares only a generic word is", () => {
    const plumber = normaliseProfile({
      ...ANSWER,
      category: "plumbing services",
      offerings: [
        { name: "Residential", category: "residential plumbing repair and maintenance", weight: 1 },
        { name: "Commercial", category: "commercial plumbing repair and maintenance", weight: 1 },
      ],
    });
    expect(offeringSeeds(plumber)).toEqual([]);

    const accountancy = normaliseProfile({
      ...ANSWER,
      category: "chartered accountant services",
      offerings: [
        { name: "Tax", category: "tax advisory", weight: 1 },
        { name: "Accounts", category: "accounting and bookkeeping", weight: 1 },
        { name: "Audit", category: "audit services", weight: 1 },
      ],
    });
    expect(offeringSeeds(accountancy)).toEqual(["tax advisory", "accounting and bookkeeping", "audit services"]);
  });
});
