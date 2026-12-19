// SPEC §7: a new page's one job on an older live page of ours is a sentence linking it.
import "./env";
import { beforeEach, expect, it, vi } from "vitest";
import { planLinkBacks, type OwnLivePage } from "../../src/lib/opportunities/refresh";
import { setOpportunityStore } from "../../src/lib/opportunities/store";
import type { Opportunity } from "../../src/lib/opportunities/types";
import { memoryStore, newMemoryState, type MemoryState } from "./memory-store";

// The stopped refreshes the store reads with the pages: none.
vi.mock("@/lib/db", () => {
  const empty = {
    select: () => empty,
    eq: () => empty,
    not: () => empty,
    is: () => empty,
    then: (resolve: (r: { data: unknown[]; error: null }) => void) => resolve({ data: [], error: null }),
  };
  const client = { from: () => empty };
  return { dbAdmin: () => client, db: () => client };
});

const AT = new Date("2026-10-21T10:07:00.000Z");
const daysAgo = (days: number) => new Date(AT.getTime() - days * 86_400_000);

function page(a: { url: string; search: string; age: number } & Partial<OwnLivePage>): OwnLivePage {
  const { search, age, ...over } = a;
  return {
    publishedAt: daysAgo(age),
    row: {
      id: `row-${a.url}`,
      siteId: "site",
      scanId: "scan",
      family: "write",
      type: "keyword_page",
      status: "open",
      targetQuery: search,
      volume: null,
      targetRef: a.url.split("/").pop(),
      evidence: { family: "write" },
      acceptance: { form: "top20", query: search },
    } as unknown as Opportunity,
    ...over,
  };
}

const PAGES: OwnLivePage[] = [
  page({
    url: "https://content.example.com/crm-pricing",
    search: "crm pricing for small teams",
    title: "CRM pricing for small teams",
    markdown: "# CRM pricing",
    age: 60,
  }),
  page({ url: "https://content.example.com/crm-pricing-compared", search: "crm pricing compared", title: "CRM pricing compared", age: 0 }),
];

let state: MemoryState;

beforeEach(() => {
  state = newMemoryState({ livePages: PAGES });
  setOpportunityStore(memoryStore(state));
});

it("a page going live plans one link back, on its nearest older live page", async () => {
  await expect(planLinkBacks({ siteId: "site", url: PAGES[1]!.url, at: AT })).resolves.toBe(1);
  expect(state.rows.map((row) => [row.type, row.target_ref, (row.evidence as { shortfall?: { cause?: string } }).shortfall?.cause])).toEqual([["refresh_page", PAGES[0]!.url, "link"]]);
});
