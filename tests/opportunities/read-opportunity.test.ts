// tests/opportunities/read-opportunity.test.ts — a Write row stored before
// rivals left sources out reads as having no rival when it names a source.
import "../generate/env";
import { describe, expect, it, vi } from "vitest";
import { dayTypes } from "@/lib/generate/research-queue";
import { missingFrom, researchedAs } from "@/lib/generate/standard";
import { TEMPLATES } from "@/lib/generate/templates";
import { readOpportunity } from "@/lib/opportunities/row";
import { opportunityById, storeScope } from "@/lib/opportunities/store";
import { buildPack } from "@/lib/generate/pipeline/pack";
import { ownersNeeded } from "@/lib/generate/pipeline/research";
import { asksOfOwn } from "@/lib/opportunities/derive/topics";
import { FACTS, opportunity, pack, report } from "../generate/fixtures";
import { AT, storedWriteRow } from "./stored-write-row";

function rivalOf(domain: string): unknown {
  const evidence = readOpportunity(storedWriteRow(domain)).evidence;
  return evidence.family === "write" ? evidence.rival : "not a write row";
}

describe("a stored Write rival is read as no rival when it is a source", () => {
  it.each(["www.google.com", "google.de", "yelp.com", "yourcareer.gov.au"])("%s reads as no rival", (domain) => {
    expect(rivalOf(domain)).toBeNull();
  });

  it("a business keeps its domain, place and address", () => {
    expect(rivalOf("bulle-baeckerei.de")).toEqual({
      domain: "bulle-baeckerei.de",
      url: { kind: "measured", value: "https://bulle-baeckerei.de/", at: new Date(AT) },
      position: { kind: "measured", value: 2, at: new Date(AT) },
    });
  });

  it("a row stored with no rival field reads as it was stored", () => {
    const row = storedWriteRow("bulle-baeckerei.de");
    const evidence = { ...(row.evidence as Record<string, unknown>) };
    delete evidence.rival;
    expect(readOpportunity({ ...row, evidence }).evidence).not.toHaveProperty("rival");
  });
});

it("the day writes a committed row as its stored type, reading only its cached results page", async () => {
  const row = { ...storedWriteRow("bulle-baeckerei.de"), plan_write_as: "how_to" as const }, asked: string[] = [];
  vi.stubGlobal("fetch", async (url: unknown) => (asked.push(new URL(String(url)).pathname), Response.json([])));
  const topic = (await storeScope.run({ byId: async () => row } as never, () => opportunityById(row.id)))!;
  expect([topic.writeAs, (await dayTypes(row.site_id, topic)).type, asked]).toEqual(["how_to", "how_to", ["/rest/v1/fetches"]]);
});

it.each(["what is chatgpt seo called", "why doesn't google show my website", "how does ai search work"])("%s, stored as documentation with a product source, is researched as its own type and records what research did not find", async (query) => {
  const stored = storedWriteRow("bulle-baeckerei.de");
  const row = { ...stored, type: "keyword_page", target_query: query, page_type: "product", source: "product", evidence: { ...(stored.evidence as object), query }, plan_write_as: "documentation" as const };
  vi.stubGlobal("fetch", async () => Response.json([]));
  const { type, own } = await dayTypes(row.site_id, readOpportunity(row));
  expect(type).toBe("qa");
  expect(TEMPLATES[researchedAs(type!, own)].research).toBe(true);
  expect(missingFrom(pack({ type: type!, claims: [] }))).toContain("outside_sources");
});

it("a question about the business itself needs no outside source, and one of its market does", () => {
  const scanned = report();
  const packed = (targetQuery: string) =>
    buildPack({ type: "qa", opportunity: opportunity({ targetQuery }), site: { businessName: "Example", domain: "example.com", doNotClaim: [], rivals: [] }, category: "project management software", byline: null, voice: null, profile: null, facts: FACTS, research: { facts: [], products: [] }, report: scanned, sitePages: [], links: [], now: new Date(AT) });
  const read = (query: string) => [ownersNeeded({ target: query, ofOwn: asksOfOwn(query, scanned) }), packed(query).missing.includes("outside_sources")];
  expect([read("what is example"), read("what is a seat limit")]).toEqual([[0, false], [2, true]]);
});
