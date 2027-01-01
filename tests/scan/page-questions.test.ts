// The reads behind the page questions: a failed or unread week never retires one, and a page taken down is never asked about.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { templateQuestion } from "../../src/lib/market/questions/template";
import "../generate/env";

interface Query {
  table: string;
  filters: [string, unknown][];
}

/** What the next read of each table answers with, and every query it was
 *  asked. A PostgREST-shaped double, thenable, that never reaches a
 *  network. */
const db = {
  queries: [] as Query[],
  answer: null as ((query: Query) => { data: unknown[] | null; error: { message: string } | null }) | null,
  client: {
    from(table: string) {
      const query: Query = { table, filters: [] };
      db.queries.push(query);
      const self = {
        select: () => self,
        eq: (column: string, value: unknown) => (query.filters.push([column, value]), self),
        not: (column: string, _operator: string, value: unknown) => (query.filters.push([column, value]), self),
        order: () => self,
        limit: () => self,
        then: (resolve: (value: { data: unknown[] | null; error: unknown }) => unknown) =>
          Promise.resolve(db.answer?.(query) ?? { data: [], error: null }).then(resolve),
      };
      return self;
    },
  },
};

vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { pageQuestionCandidates, pageQuestionHistory } = await import("../../src/lib/scan/page-questions");

const SITE_ID = "55555555-5555-4555-8555-555555555555";
const DOMAIN = "example.com";
/** A rival's domain that carries none of the site's own brand token.
 *  `classifyReferences` reads a *mention* as the brand token — the first
 *  label of the site's domain, "example" — appearing whole in a reference,
 *  so "rival.example.net" is a mention of this site and would make every
 *  week below a week the site was named. */
const RIVAL = "othersite.net";

function publication(a: {
  n: number;
  search?: string | null;
  acceptance?: unknown;
  locale?: unknown;
  unpublishedAt?: string | null;
  liveUrl?: string | null;
}): Record<string, unknown> {
  return {
    id: `pub-${a.n}`,
    live_url: a.liveUrl === undefined ? `https://content.example.com/page-${a.n}` : a.liveUrl,
    unpublished_at: a.unpublishedAt ?? null,
    drafts: {
      locale: a.locale,
      opportunities:
        a.search === null
          ? null
          : { target_query: a.search ?? `search ${a.n}`, acceptance: a.acceptance ?? null },
    },
  };
}

beforeEach(() => {
  db.queries.length = 0;
  db.answer = null;
});

describe("the candidates — §9's live pages, each with its own question", () => {
  it("words a German page's question in German", async () => {
    db.answer = () => ({ data: [publication({ n: 2, search: "was kostet ein klempner", locale: { country: "DE", language: "de" } })], error: null });
    const [candidate] = await pageQuestionCandidates({ siteId: SITE_ID, ownRankedRows: [] });
    expect([candidate?.question, candidate?.search]).toEqual([templateQuestion("was kostet ein klempner", "de"), "was kostet ein klempner"]);
    expect(candidate?.question).toMatch(/\?$/);
  });

  it("leaves out a page that was taken down, one with no address, and one with no target", async () => {
    db.answer = () => ({
      data: [
        publication({ n: 1, unpublishedAt: "2026-09-01T00:00:00.000Z" }),
        publication({ n: 2, liveUrl: null }),
        publication({ n: 3, search: null }),
        publication({ n: 4, search: "   " }),
        publication({ n: 5 }),
      ],
      error: null,
    });
    const candidates = await pageQuestionCandidates({ siteId: SITE_ID, ownRankedRows: [] });
    expect(candidates.map((c) => c.publicationId)).toEqual(["pub-5"]);
  });

  it("asks once per search, however many pages the site has on it", async () => {
    db.answer = () => ({
      data: [publication({ n: 1, search: "one search" }), publication({ n: 2, search: "One Search " })],
      error: null,
    });
    const candidates = await pageQuestionCandidates({ siteId: SITE_ID, ownRankedRows: [] });
    expect(candidates).toHaveLength(1);
  });

  it("asks only about this site, and only about pages that went live", async () => {
    db.answer = () => ({ data: [], error: null });
    await pageQuestionCandidates({ siteId: SITE_ID, ownRankedRows: [] });
    const query = db.queries.at(-1);
    expect(query?.table).toBe("publications");
    expect(query?.filters).toContainEqual(["site_id", SITE_ID]);
    expect(query?.filters).toContainEqual(["published_at", null]);
  });

  it("answers nothing where the read failed — a measurement is never taken down by it", async () => {
    db.answer = () => ({ data: null, error: { message: "connection refused" } });
    await expect(pageQuestionCandidates({ siteId: SITE_ID, ownRankedRows: [] })).resolves.toEqual([]);
  });
});

/** One stored week, as the history read hands it back. */
function week(a: { asked: readonly string[]; named: readonly string[]; unread?: readonly string[] }) {
  return {
    week_start: "2026-08-31",
    report: {
      version: 15,
      pageQuestions: {
        measuredAt: "2026-08-31T06:00:00.000Z",
        ownDomain: DOMAIN,
        tracked: 12 + a.asked.length,
        cap: 24,
        retired: [],
        rows: [...a.asked, ...(a.unread ?? [])].map((id) => ({
          publicationId: id,
          liveUrl: `https://content.example.com/${id}`,
          question: { n: 13, wording: { source: "model", text: "Is it?" }, search: `search ${id}` },
          cell: { kind: "no_answer" },
          engines: [
            {
              engine: "ai_overview",
              cell: (a.unread ?? []).includes(id)
                ? { kind: "unmeasured", reason: "not_attempted" }
                : a.named.includes(id)
                  ? { kind: "answered", citedDomains: [DOMAIN], namesCustomer: true }
                  : { kind: "answered", citedDomains: [RIVAL], namesCustomer: false },
            },
          ],
        })),
      },
    },
  };
}

describe("the misses — the run of weeks that asked and heard nothing", () => {
  it("does not count a week that could not read a page's answer at all", async () => {
    db.answer = () => ({
      data: [week({ asked: ["pub-1"], named: [], unread: ["pub-2"] }), week({ asked: ["pub-1"], named: [], unread: ["pub-2"] })],
      error: null,
    });
    const { misses } = await pageQuestionHistory(SITE_ID);
    expect(misses.get("pub-1")).toBe(2);
    expect(misses.get("pub-2")).toBeUndefined();
  });

  it("counts nothing where the read failed — a lost slot is permanent, a kept one costs 0.24¢", async () => {
    db.answer = () => ({ data: null, error: { message: "connection refused" } });
    expect((await pageQuestionHistory(SITE_ID)).misses.size).toBe(0);
  });
});
