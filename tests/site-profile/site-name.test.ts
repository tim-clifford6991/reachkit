// A call to action, a placeholder or a vendor's name is never a site's name.
import { describe, expect, it } from "vitest";
import { namesSite } from "../../src/lib/measure/drivers";
import { promptSiteName } from "../../src/lib/market/prompts/names";
import { brandName, storedSiteName } from "../../src/lib/site-profile/site-name";

// The titles and names below are the sites' own, as their home pages
// published them and as production stored them on 2026-10-10.
describe("a call to action, a section or a category is no name (issue 1384)", () => {
  it("reads a stored call to action or category as no name, and falls back to the domain's", () => {
    expect(brandName(["Sign up for free"], "hotjar.com")).toBe("Hotjar");
    expect(brandName(["HRIS"], "deel.com")).toBe("Deel");
    for (const phrase of ["Log in", "Get started", "Pricing", "Home", "Welcome", "Startseite", "Jetzt kostenlos testen"]) {
      expect(brandName([phrase], "fletcher-electric.co.uk")).toBe("Fletcher Electric");
    }
  });
});

describe("a stored name is read by the rule wherever it is read (issue 1479)", () => {
  it("a placeholder or a protection page's name is no name, from any source", () => {
    expect(storedSiteName({ domain: "example.com", site_name: "<UNKNOWN>" })).toBeNull();
    expect(storedSiteName({ domain: "sage.com", site_name: "Cloudflare" })).toBeNull();
    expect(storedSiteName({ domain: "freshworks.com", site_name: "Just a moment..." })).toBeNull();
    expect(brandName(["Just a moment...", "Freshworks | Customer service software"], "freshworks.com")).toBe("Freshworks");
    expect(storedSiteName({ domain: "cloudflare.com", site_name: "Cloudflare" })).toBe("Cloudflare");
  });

  it("an AI answer that says a stored call to action or a vendor's name does not name the site", () => {
    const deel = promptSiteName(storedSiteName({ domain: "deel.com", site_name: "HRIS" }), "deel.com");
    expect(deel).toBe("Deel");
    expect(namesSite("An HRIS keeps employee records in one place.", deel, "deel.com")).toBe(false);
    expect(namesSite("Deel runs payroll in 150 countries.", deel, "deel.com")).toBe(true);
    const sage = promptSiteName(storedSiteName({ domain: "sage.com", site_name: "Cloudflare" }), "sage.com");
    expect(namesSite("Cloudflare protects the site.", sage, "sage.com")).toBe(false);
  });
});
