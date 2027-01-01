// Issue 1539, condition 1: a stored AI answer that names the business and
// states a price, place or count contradicting a site fact yields one
// finding naming both; a matching figure yields none.
import { describe, expect, it } from "vitest";
import { figuresIn, misstatedFacts, statementsOf, type SiteFacts } from "@/lib/market/prompts/misstated";

const SITE = { siteName: "Acme", ownDomain: "acme.example", rivals: [{ name: "Rivalo", domain: "rivalo.example" }] };
const PRICING = "https://acme.example/pricing";

const facts = (over: Partial<SiteFacts> = {}): SiteFacts => ({
  prices: [{ text: "€49 per month", url: PRICING }],
  statements: [{ text: "Trusted by 1,200 customers", url: "https://acme.example/" }],
  places: [{ text: "Based in Berlin, Germany", url: "https://acme.example/about" }],
  ...over,
});

const findings = (text: string, language: "en" | "de" = "en", site: SiteFacts = facts()) =>
  misstatedFacts({ answers: [{ states: statementsOf({ text, ...SITE, language }) }], facts: site, language });

describe("an AI answer that misstates the business (issue 1539)", () => {
  it("a price the site does not state is one finding naming both", () => {
    expect(findings("Acme is a tool for small shops. Acme plans from €29 a month.")).toEqual([
      { kind: "price", aiSays: "€29", answer: "Acme plans from €29 a month.", siteSays: "€49 per month", url: PRICING },
    ]);
  });

  it("a matching price, written another way, is none", () => {
    expect(findings("Acme costs 49 EUR a month.")).toEqual([]);
    expect(findings("Acme kostet 49,00 € im Monat.", "de")).toEqual([]);
    // A German website is read under English pages too.
    expect((["en", "de"] as const).map((language) => figuresIn("49,90 € statt 1.490,00 € im Monat", language).flatMap((figure) => figure.values))).toEqual([["49.9", "1490"], ["49.9", "1490"]]);
  });

  it("a price in a line about a rival, or in a currency the site never prices in, is none", () => {
    expect(findings("| **Rivalo** | $29/mo |\n| **Acme** | €49/mo |")).toEqual([]);
    expect(findings("Acme costs $29 a month.")).toEqual([]);
    expect(findings("Acme is cheaper than Rivalo, which starts at €29.")).toEqual([]);
  });
});
