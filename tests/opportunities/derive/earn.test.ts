// SPEC §0 · issue 478 — the Earn family: a platform names a rival and not the
// customer, and the answer is a citable asset on the customer's own domain.
import "../env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SerpResult } from "../../../src/lib/vendors/dataforseo/types";
import type { CanonicalDomain } from "../../../src/lib/scan/domain";
import { earnAssetFor, earnCandidates } from "../../../src/lib/opportunities/derive/earn";
import { onePerSearch } from "../../../src/lib/opportunities/derive";
import { writeCandidates } from "../../../src/lib/opportunities/derive/write";
import { SCAN_ID, SITE_ID, question, reportOf, search, serp, smallCounts, unreadableCounts } from "../fixtures";

const base = { siteId: SITE_ID, scanId: SCAN_ID, ownRanked: 0 };
const counts = () => smallCounts(["appcues.com", "userpilot.com", "g2.com"]);

const answerCitingPlatform = serp({
  aiOverview: { present: true, asynchronousAiOverview: true, referenceDomains: ["g2.com", "appcues.com"] },
});

describe("one Earn candidate per market question, from the measured surfaces alone", () => {
  it("over a top ten nobody could size and no difficulty, a Write and an Earn target rank by their demand, their top ten kept unmeasured", () => {
    const report = reportOf({ questions: [question()], serps: [answerCitingPlatform] });
    const rankedCounts = unreadableCounts(["appcues.com", "userpilot.com", "g2.com"]);
    const rows = [...writeCandidates({ ...base, report, rankedCounts }).candidates, ...earnCandidates({ ...base, report, rankedCounts }).candidates];
    expect(rows.map((row) => [row.family, row.fitBand, row.evidence.family !== "fix" && row.evidence.target?.topTen?.kind])).toEqual([["write", "winnable", "unmeasured"], ["earn", "winnable", "unmeasured"]]);
  });

  it("an AI answer citing a platform beside a rival, and not the customer, yields one named-on row", () => {
    const report = reportOf({ questions: [question()], serps: [answerCitingPlatform] });
    const { candidates } = earnCandidates({ ...base, report, rankedCounts: counts() });

    expect(candidates).toHaveLength(1);
    const only = candidates[0]!;
    expect(only).toMatchObject({ type: "listed_page", family: "earn", fitBand: "winnable" });
    expect(only.evidence).toMatchObject({
      source: { surface: "ai_answer", ref: "g2.com" },
      rival: { domain: "appcues.com" },
      asset: "comparison_table",
    });
    expect(only.acceptance).toEqual({ form: "named_on", question: question().text });
  });

  it("with no such answer, a top ten holding a platform and a rival but not the customer yields a top-20 row", () => {
    const listed = serp({
      organic: [
        { position: 1, domain: "g2.com", url: "https://g2.com/c", title: "G2" },
        { position: 2, domain: "appcues.com", url: "https://appcues.com/a", title: "Appcues" },
      ],
      aiOverview: { present: false, asynchronousAiOverview: false, referenceDomains: [] },
    });
    const report = reportOf({ questions: [question()], serps: [listed] });
    const [only] = earnCandidates({ ...base, report, rankedCounts: counts() }).candidates;
    expect(only?.evidence).toMatchObject({ source: { surface: "search_result", ref: "g2.com" } });
    expect(only?.acceptance).toEqual({ form: "top20", query: question().search.keyword });
  });

  it("no platform on either surface, or an answer that names the customer, yields nothing", () => {
    const noPlatform = reportOf({ questions: [question()], serps: [serp()] });
    expect(earnCandidates({ ...base, report: noPlatform, rankedCounts: counts() }).candidates).toEqual([]);

    const named = serp({
      organic: [{ position: 1, domain: "example.com", url: "https://example.com/", title: "Us" }],
      aiOverview: { present: true, asynchronousAiOverview: true, referenceDomains: ["g2.com", "example.com", "appcues.com"] },
    });
    const report = reportOf({ questions: [question()], serps: [named] });
    expect(earnCandidates({ ...base, report, rankedCounts: counts() }).candidates).toEqual([]);
  });
});

describe("the asset is chosen from the query's shape", () => {
  it.each([
    ["hubspot integration for onboarding", "integration_page"],
    ["appcues vs userpilot", "comparison_table"],
    ["best user onboarding software", "comparison_table"],
    ["user onboarding completion rates", "original_data_page"],
  ])("%j asks for %s", (query, asset) => {
    expect(earnAssetFor(query)).toBe(asset);
  });
});

describe("one search plans one page: Improve, then Earn, then Write", () => {
  it("an Earn row for a search displaces the Write row for the same search", () => {
    const report = reportOf({
      questions: [question({ search: search({ keyword: "best user onboarding software" }) })],
      serps: [answerCitingPlatform],
    });
    const earn = earnCandidates({ ...base, report, rankedCounts: counts() }).candidates;
    const write = writeCandidates({ ...base, report, rankedCounts: counts() }).candidates;
    expect(write).toHaveLength(1);
    expect(onePerSearch([...earn, ...write]).map((c) => c.type)).toEqual(["listed_page"]);
  });
});

describe("a top ten Google hides behind its redirects never reads the customer as absent", () => {
  const stored = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../market/rivals/fixtures/au-baker-d149c119.json"), "utf8")) as { organic: SerpResult["organic"] };
  const onBaker = (organic: SerpResult["organic"]) =>
    earnCandidates({
      ...base,
      report: {
        ...reportOf({
          questions: [question({ search: search({ keyword: "baker" }) })],
          serps: [serp({ organic, aiOverview: { present: false, asynchronousAiOverview: false, referenceDomains: [] } })],
        }),
        domain: "bakersdelight.com.au" as CanonicalDomain,
      },
      rankedCounts: smallCounts(["google.com", "yourcareer.gov.au", "wikipedia.org", "bakingcareer.com.au"]),
    }).candidates;

  it("stored AU baker top ten (d149c119): no Earn row, so none claims bakersdelight.com.au is absent", () => {
    expect(onBaker(stored.organic)).toEqual([]);
  });

  it("the same top ten without its redirects still yields its search-result row", () => {
    const plain = stored.organic.filter((row) => row.domain !== "google.com");
    expect(onBaker(plain).map((c) => (c.evidence.family === "earn" ? c.evidence.rival.domain : null))).toEqual(["yourcareer.gov.au"]);
  });
});
