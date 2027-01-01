import { describe, expect, it } from "vitest";
import { knownPlaces } from "../../../src/lib/measure/known-places";
import { unmeasured } from "../../../src/lib/measure/measured";
import { placeOf, searchRowsFor } from "../../../src/lib/measure/page-reading";
import { topTensOf } from "../../../src/lib/opportunities/cluster";
import { isJobRow, resolvedHost, resolvedOf, isJobSearch, isPublicHost } from "../../../src/lib/market/rivals/domains.ts";

describe("a page for job seekers and a public body are sources, read one way for the rivals and the topics", () => {
  it.each([
    "Job lot clearance sale",
    "Smith Electrical | No Job Too Small | Leeds",
    "Mode d'emploi du lave-vaisselle",
    "What does a CRM do? | Acme",
    "What does a PEO do for small businesses",
    "Was macht eine gute Website aus",
    "Que fait une agence SEO",
    "Wat doet een CRM-systeem",
  ])("never reads a business's own title as a job page, nor its search as a job seeker's: %s", (title) => {
    expect(isJobRow({ domain: "example.com", url: "https://example.com/shop", title })).toBe(false);
    expect(isJobSearch([{ domain: "example.com", title }, { domain: "rival.example", title }], "software")).toBe(false);
  });

  it("reads a government, a university or a public service by its suffix, never a business beside it", () => {
    for (const host of ["yourcareer.gov.au", "www.tn.gov", "irs.gov", "x.govt.nz", "x.gouv.fr", "x.gob.mx", "uni.ac.uk", "x.edu"]) {
      expect(isPublicHost(host), host).toBe(true);
    }
    for (const host of ["bakery.com.au", "govtech.com", "gobakery.mx", "example.fr"]) expect(isPublicHost(host), host).toBe(false);
  });
});

describe("a result behind a Google redirect is resolved to its site or read as nobody's, never google.com", () => {
  it("a token goto row with no breadcrumb is unresolved, not google.com", () => {
    expect(resolvedHost({ domain: "google.com", url: "https://google.com/goto?url=CAESmQEBk1Nw", websiteName: "SEEK" })).toBeNull();
    expect(resolvedHost({ domain: "", url: "https://google.com/goto?url=CAESmQEBk1Nw" })).toBeNull();
    // Google's own pages stay Google's.
    expect(resolvedHost({ domain: "support.google.com", url: "https://support.google.com/business/answer/1" })).toBe("support.google.com");
  });

  it("a stored top ten of goto rows names no google.com, never says the site's own page is absent, and joins no two searches", () => {
    const at = new Date("2026-11-13T00:00:00Z");
    const goto = (position: number, domain: string) => ({ position, domain, url: `https://google.com/goto?url=CAES${position}`, title: "" });
    // As stored before the site was resolved (`google.com`) and after it (the real host); one row is the customer's own.
    const serp = { kind: "measured" as const, value: { organic: [goto(1, "google.com"), goto(2, "rival.com"), goto(3, "customer.com")] }, at };
    const questions = { kind: "measured" as const, value: [{ search: { keyword: "crm" } }, { search: { keyword: "crm software" } }], at };
    const report = { domain: "customer.com", questions, serps: [serp, serp], ownRanked: unmeasured<number>("not_attempted", at), ownRankedRows: [], pageQuestions: null, verdict: { measuredAt: at } };
    expect(resolvedOf(serp.value.organic).map((row) => row.domain)).toEqual(["rival.com", "customer.com"]);
    expect(placeOf(searchRowsFor(knownPlaces(report), "crm", { tracked: false }), ["https://customer.com/crm"]).kind).toBe("unmeasured");
    expect(topTensOf(report as never).size).toBe(0);
  });
});
