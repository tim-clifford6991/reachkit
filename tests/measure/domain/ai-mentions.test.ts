// Issue 1420 — an AI answer that names the brand is a mention, read from its
// text and its cited addresses as well as its reference hosts. The answers
// below are the customer panel's stored AI Mode answers (`fetches` rows in
// `scripts/panel/evidence/`), the same `ai_overview` shape the organic SERP
// carries.
import "../../generate/env";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { aiPagesFor, aiQuestionsOf, type AiPages } from "../../../src/app/(account)/app/_overview/ai-pages.ts";
import type { PublishedPage } from "../../../src/lib/measure/published.ts";
import { ownOf, type Own } from "../../../src/lib/host.ts";
import { answersAt } from "../../../src/lib/market/rivals/domains.ts";
import { aiPresenceOf, classifyReferences } from "../../../src/lib/measure/drivers.ts";
import { measured } from "../../../src/lib/measure/measured.ts";
import { aiAnswersOf, aiWindowOf, type TilePage, type TilePass } from "../../../src/lib/measure/results.ts";
import { parseSerp } from "../../../src/lib/vendors/dataforseo/serp.ts";

const AT = new Date("2026-10-14T00:00:00.000Z");

type Stored = { source: string; cache_key: string; payload: { text: string; citedDomains: string[]; citedUrls?: string[] }[] };
const answerOf = (domain: string, search: string): Stored["payload"][number] => {
  const rows = JSON.parse(readFileSync(new URL(`../../../scripts/panel/evidence/${domain}.json`, import.meta.url), "utf8")) as Stored[];
  const row = rows.find((r) => r.source === "serp/google/ai_mode" && r.cache_key.startsWith(`${search}|`));
  if (row?.payload[0] === undefined) throw new Error(`no stored answer for ${search}`);
  return row.payload[0];
};
const said = (a: Stored["payload"][number]) => ({ urls: a.citedUrls ?? [], text: a.text, siteName: null });

describe("issue 1420 — what an AI answer names", () => {
  const tattly = answerOf("tattly.com", "Where do people actually recommend for the best stick on tattoos?");

  it("an answer that names Tattly in its text, citing only other sites, is a mention and no citation", () => {
    expect(tattly.citedDomains).not.toContain("tattly.com");
    expect(classifyReferences(tattly.citedDomains, "tattly.com")).toEqual({ cited: false, mentioned: false, possiblyOther: false });
    expect(classifyReferences(tattly.citedDomains, "tattly.com", said(tattly))).toEqual({ cited: false, mentioned: true, possiblyOther: false });
  });

  it("a brand word inside a longer word is not a mention: “tatt” is inside “tattoos” and “Tattly” only", () => {
    expect(classifyReferences(tattly.citedDomains, "tatt.com", said(tattly)).mentioned).toBe(false);
  });

  it("an answer that cites the site is a citation", () => {
    const hinkel = answerOf("baeckerei-hinkel.de", "traditionsbäcker in meiner nähe");
    expect(classifyReferences(hinkel.citedDomains, "baeckerei-hinkel.de", said(hinkel)).cited).toBe(true);
  });

  it("the site's own name counts where the profile knows it; a cited review page whose path names the brand counts", () => {
    expect(classifyReferences([], "tattly-hr.com", { text: "Try Tattly Payroll or Gusto.", siteName: "Tattly Payroll" }).mentioned).toBe(true);
    expect(classifyReferences(["g2.com"], "rippling.com", { urls: ["https://www.g2.com/products/rippling/reviews"] })).toEqual({
      cited: false,
      mentioned: true,
      possiblyOther: false,
    });
  });
});

it("a local business stored as named beside a cited host that carries its name counts once and alike in the one AI count and the tile's marks", () => {
  const read = classifyReferences(["joesplumbing.net"], "joesplumbing.com", { text: "Joes Plumbing in Leeds is well reviewed.", siteName: "Joes Plumbing", town: "Leeds" });
  const cell = { kind: "answered", citedDomains: ["joesplumbing.net"], namesCustomer: read.cited, ...(read.mentioned ? { named: true } : {}) } as const;
  const report = { pageQuestions: { rows: [{ publicationId: "p", question: { search: "plumber leeds" }, engines: [], cell }] } };
  const pass = { weekStart: "2026-12-21", at: AT.toISOString(), healthy: true, report, prompts: null, overview: [{ search: "plumber leeds", cell }] } as unknown as TilePass;
  const page = { id: "p", liveUrl: "https://joesplumbing.com/a", publishedAt: "2026-01-01", unpublishedAt: null } as unknown as TilePage;
  expect(aiWindowOf([pass], [page], "2026-12-21").mentioned.size).toBe(1);
  const republished = { weeks: 4, rows: [{ id: "p2", address: "joesplumbing.com/a", mark: "mentions", question: null }] } as unknown as AiPages;
  expect(aiQuestionsOf(republished, [pass], [page])!.rows.map((row) => row.best)).toEqual(["mentions"]);
  expect(aiAnswersOf([pass], "2026-12-21", "joesplumbing.com")).toMatchObject({ k: 1, n: 1 });
});

it("a pass that failed a health check still counts the page questions it read, and never one it did not", () => {
  const row = (publicationId: string, cell: object) => ({ publicationId, question: { search: `${publicationId} leeds` }, engines: [{ engine: "chatgpt", cell }] });
  const pass = (rows: object[]) => ({ weekStart: "2026-12-14", at: AT.toISOString(), healthy: false, report: { pageQuestions: { rows } } }) as unknown as TilePass;
  const page = (id: string) => ({ id, liveUrl: `https://joesplumbing.com/${id}`, publishedAt: "2026-01-01", unpublishedAt: null }) as unknown as TilePage;
  const listed = { weeks: 4, rows: ["a", "b"].map((id) => ({ id, title: id, address: `joesplumbing.com/${id}`, question: null, mark: "unchecked" })) } as unknown as AiPages;
  const [read, cut] = [row("a", { kind: "answered", namesCustomer: true }), row("b", { kind: "unmeasured", reason: "not_attempted" })];
  expect([...aiWindowOf([pass([read, cut])], [page("a"), page("b")], "2026-12-14").asked]).toHaveLength(1);
  expect(aiQuestionsOf(listed, [pass([read, cut])], [page("a"), page("b")])!.rows.map((r) => [r.page.id, r.best])).toEqual([["a", "mentions"], ["b", "unchecked"]]);
  expect(aiWindowOf([pass([cut])], [page("b")], "2026-12-14").asked.size).toBe(0);
  expect(aiQuestionsOf(listed, [pass([cut])], [page("b")])!.rows.map((r) => r.lastAsked)).toEqual([null, null]);
});

it("only an answer that left the site out reads as not mentioned; no answer shown and a failed read never do", () => {
  const cells = { silent: { kind: "no_answer" }, failed: { kind: "unmeasured", reason: "not_attempted" }, other: { kind: "answered", namesCustomer: false } };
  const rows = Object.entries(cells).map(([id, cell]) => ({ publicationId: id, question: { search: id }, engines: [{ engine: "chatgpt", cell }], cell }));
  const pass = { weekStart: "2026-12-21", at: AT.toISOString(), healthy: true, report: { pageQuestions: { rows } } } as unknown as TilePass;
  const pages = Object.keys(cells).map((id) => ({ id, title: id, url: `https://joesplumbing.com/${id}`, liveUrl: `https://joesplumbing.com/${id}`, publishedAt: new Date("2026-01-01"), unpublishedAt: null }));
  const { asked, answered, linked, mentioned } = aiWindowOf([pass], pages as unknown as TilePage[], "2026-12-21");
  const listed = aiPagesFor(pages as unknown as PublishedPage[], [], AT, { weeks: 4, asked: [...asked], answered: [...answered], linked: [...linked], mentioned: [...mentioned] }, []);
  expect(listed!.rows.map((row) => [row.id, row.mark])).toEqual([["silent", "no_answer"], ["other", "none"]]);
  expect(aiQuestionsOf(listed, [pass], pages as unknown as TilePage[])!.rows.map((row) => [row.page.id, row.best])).toEqual([["silent", "no_answer"], ["other", "none"]]);
});

it("a name is another company's where the answer cites that company's domain and never the site's, town or none", () => {
  const read = (...hosts: string[]) => classifyReferences(hosts, "tattly.com", { text: "Tattly is one option." }).mentioned;
  expect([read("tattly.io"), read("tattly.io", "tattly.com"), read("g2.com")]).toEqual([false, true, true]);
});

it("the domain a site's home page redirects to is the site: an answer citing it links to it, and a page on a shared site is nobody's address", () => {
  const read = (own: Own) => classifyReferences(["thetattly.com"], own, { text: "Tattly is one option." });
  const own = ownOf({ domain: "tattly.com", answersAt: answersAt("tattly.com", "https://www.thetattly.com/en/") });
  expect([read("tattly.com"), read(own)]).toEqual([{ cited: false, mentioned: false, possiblyOther: true }, { cited: true, mentioned: true, possiblyOther: false }]);
  expect(["https://www.tattly.com/", "https://booksy.com/", "https://www.facebook.com/tattly", "https://parked.com/sale/tattly.com", "https://parked.com/?domain=tattly.com", "https://tattly.square.site/", "https://login.example.net/", null].map((url) => answersAt("tattly.com", url))).toEqual(Array(8).fill(undefined));
  expect(answersAt("tattly.com", "https://tattly.myshopify.com/")).toBe("tattly.myshopify.com");
});

describe("issue 1420 — the AI Overview's text is kept from the SERP already bought, and AI presence reads it", () => {
  const item = (markdown: string) => ({
    type: "ai_overview",
    asynchronous_ai_overview: false,
    markdown,
    items: [{ type: "ai_overview_element", references: [{ domain: "g2.com", url: "https://www.g2.com/categories/hr" }] }],
  });

  it("keeps the overview's text, cut to its cap", () => {
    const [kept] = parseSerp({ items: [item("Rippling and ADP lead the category.")] })!;
    expect(kept!.aiOverview.text).toBe("Rippling and ADP lead the category.");
    const [long] = parseSerp({ items: [item("x".repeat(10_000))] })!;
    expect(long!.aiOverview.text!.length).toBeLessThan(10_000);
  });

  it("an overview that names the brand and links only to review sites is a mention, and counts in full", () => {
    const [serp] = parseSerp({ items: [item("Rippling and ADP lead the category.")] })!;
    const serps = Array.from({ length: 4 }, () => measured<SerpResult>(serp!, AT));
    const m = aiPresenceOf({ serps, ownDomain: "rippling.com", at: AT });
    expect(m.kind === "unmeasured" ? null : m.value).toBe(100);
  });
});

describe("issue 1420 review — a brand that is an ordinary word is named only as a name", () => {
  // Every stored AI Mode and ChatGPT answer in production whose text holds
  // one of these words (a read-only export of `fetches`, 2026-10-14). None
  // of these brands' own sites has a stored answer, so these are answers
  // about other markets; read by hand, only the Notion one names the brand.
  type Row = { brand: string; id: string; text: string; citedUrls: string[] };
  const rows = JSON.parse(readFileSync(new URL("./fixtures/common-word-brands.json", import.meta.url), "utf8")) as Row[];
  const domain: Record<string, string> = { make: "make.com", close: "close.com", notion: "notion.so", sage: "sage.com", loom: "loom.com", box: "box.com", front: "front.com", wave: "wave.com" };
  const named = new Set(["notion:b21fe5fc"]);

  it.each(rows.map((row) => [`${row.brand} ${row.id.slice(0, 8)}`, row] as const))("%s", (_, row) => {
    const { mentioned } = classifyReferences([], domain[row.brand]!, { text: row.text, urls: row.citedUrls, siteName: null });
    expect(mentioned).toBe(named.has(`${row.brand}:${row.id.slice(0, 8)}`));
  });

  const make = (text: string, urls: string[] = []) => classifyReferences([], "make.com", { text, urls, siteName: null }).mentioned;

  it("“make” as a verb names nobody; Make as a name does", () => {
    expect(make("You can make a workflow that sends a form to Slack. Make sure it runs daily.")).toBe(false);
    expect(make("- **Make** (formerly Integromat): visual scenarios with branching.")).toBe(true);
    expect(make("Zapier and Make are the usual picks for small teams.")).toBe(true);
    expect(make("Try Make for free, or read the docs at make.com.")).toBe(true);
    expect(make("## Tools to Make Your Site Faster")).toBe(false);
    expect(make("Make and n8n both self-host. Make (formerly Integromat) is cheaper.")).toBe(true);
    expect(make("Close the gaps first. Make sure every page loads.")).toBe(false);
  });

  it("a less common word keeps a sentence's first word, never its lowercase", () => {
    const rippling = (text: string) => classifyReferences([], "rippling.com", { text, siteName: null }).mentioned;
    expect(rippling("Rippling and ADP lead the category.")).toBe(true);
    expect(rippling("The rippling effect of payroll errors is real.")).toBe(false);
  });

  it("a cited address names the brand only where a path segment is its slug", () => {
    expect(make("", ["https://zapier.com/blog/how-to-make-a-form"])).toBe(false);
    expect(make("", ["https://www.g2.com/reviews/make"])).toBe(true);
  });

  it("a weekday's capital is no sign of the name; its domain and its markup are", () => {
    const monday = (text: string) => classifyReferences([], "monday.com", { text, siteName: null }).mentioned;
    expect(monday("Reports go out on Monday mornings.")).toBe(false);
    expect(monday("Asana and Monday.com both offer boards.")).toBe(true);
    expect(monday("1. **Monday** – boards for every team")).toBe(true);
  });
});
