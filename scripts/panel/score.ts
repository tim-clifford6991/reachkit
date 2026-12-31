// scripts/panel/score.ts — `npm run panel -- --score <pages.json>`: whether a week's pages are good. Seven yes/no
// questions a page, the owner's definition (2026-12-06): five counted from the stored row at 0¢ (two of them halves),
// four asked of one judge call at the writer tier; a page is good when every one asked of its type is yes. It reads an export of stored
// rows (`--select` prints the read-only query), so it holds no production key, and it never writes a row.
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArticleHead, HostedArticle, type Resolved } from "@/app/(hosted)/hosted-page/[[...slug]]/article";
import { servesOf } from "@/app/(hosted)/hosted-page/[[...slug]]/chrome";
import { readDescription, readFaq, type HostedPage } from "@/lib/publish/destinations/hosted";
import { measuredLocale } from "@/lib/locale/locales";
import { identityOfRows, type IdentityRow } from "@/lib/publish/destinations/hosted/store";
import { mainSiteOf } from "@/lib/site-profile/main-site-row";
import { readHeading } from "@/lib/publish/destinations/hosted/page-fields";
import { readingIn } from "@/lib/presentation/copy/reader";
import { readCitations, runsOf, sentencesIn } from "@/lib/generate/citations";
import { readPack, type ContextPack } from "@/lib/generate/pipeline/pack";
import { citedIndependent } from "@/lib/generate/pipeline/source-tier";
import { traceableNumerals, untraceableIn } from "@/lib/generate/rules/brief";
import { urlKey } from "@/lib/generate/links/select";
import { costCentsFor, tierBinding } from "@/lib/llm/tiers";
import { inlineText, parseMarkdown } from "@/lib/publish/render/markdown";
import { cents } from "../lib/money.mjs";
import { appendSpend } from "../spend-log.mjs";

/** One exported row: a site's draft and its first live publication's day in the site's own time zone. */
export interface ScoredRow {
  id: string;
  site_id?: string;
  domain: string;
  /** The site's stored category: the kind of business the card reports by. */
  category?: string | null;
  title: string | null;
  body_md: string;
  meta: unknown;
  scheduled_for: string;
  /** A test write, never published (SPEC §0 *Test site*). */
  test?: boolean;
  cost_cents: number;
  live_url: string | null;
  published_day: string | null;
  /** The stored rows the hosted page draws the business from (`identityOfRows`); absent on an older export. */
  profile?: IdentityRow | null;
  main_site?: unknown;
  market?: unknown;
  removed_claims?: string[] | null;
}

/** Pages a site gives the panel at most, so no one site outweighs the rest. */
export const PER_SITE = 4;

/** The read-only export, run by the coordinator: the newest written drafts of the last `days` days of every site with
 *  one, test and paying alike, so a new customer joins with its first page and there is no list to keep. A test draft is
 *  stored undated, so it counts on the day it was written. */
export const selectSql = (days: number): string =>
  `select coalesce(json_agg(p order by p.scheduled_for, p.id), '[]') from (select d.id, s.id as site_id, s.domain, s.category, d.title, d.body_md, d.meta, dd.day as scheduled_for, coalesce(d.meta->>'test', 'false') = 'true' as test, d.cost_cents, pu.live_url, case when sp.domain is null then null else json_build_object('domain', sp.domain, 'site_name', sp.site_name, 'home_title', sp.inventory->0->>'title', 'logo_type', sp.logo_type, 'claims', sp.claims) end as profile, sp.main_site, s.market, e.removed->'claims' as removed_claims, (pu.published_at at time zone coalesce(s.timezone, 'UTC'))::date as published_day, row_number() over (partition by s.id order by dd.day desc, d.id) as nth from drafts d cross join lateral (select coalesce(d.scheduled_for, d.created_at::date) as day) dd join sites s on s.id = d.site_id left join site_profiles sp on sp.domain = s.domain left join site_profile_edits e on e.site_id = s.id left join lateral (select live_url, published_at from publications where draft_id = d.id and published_at is not null order by published_at limit 1) pu on true where d.body_md is not null and dd.day between current_date - ${Math.floor(days)} and current_date - 1) p where p.nth <= ${PER_SITE};`;

export const QUESTIONS = ["targeted title", "about this business", "strong sources", "claims hold", "q&a pairs", "machine-readable", "day's best move"] as const;
/** `null` is unknown. */
type Answer = boolean | null | "not asked";
/** Not asked when the code's half is not, no when either half is no, unknown when either is unknown. */
const both = (a: Answer, b: Answer): Answer => (a === "not asked" ? a : a === false || b === false ? false : a === null || b === null ? null : true);

const FIGURE_RE = /\p{N}/u;

const sentencesOf = (body: string): string[] => runsOf(parseMarkdown(body)).flatMap(({ run }) => sentencesIn(run).map((sentence) => inlineText(sentence)));

/** The business's own passages the page was written from, each with its address. */
const ownPassages = (pack: ContextPack | null): { url: string; text: string }[] => [...(pack?.first?.pages ?? []), ...(pack?.facts ?? []).map((fact) => ({ url: fact.url, text: fact.passage }))];

/** The code's answers, from the row alone: the same row always gives the same answers. */
export function counted(row: ScoredRow): { strong: Answer; sourced: Answer; pairs: Answer; readable: Answer; best: Answer } {
  const meta = (row.meta ?? {}) as Record<string, unknown>, pack = readPack(row.meta), citations = readCitations(row.meta);
  // The pipeline's own count (`meta.pack.mix.independent`): no source is refused for its date alone (SPEC §7).
  const cited = new Set((citations?.entries ?? []).filter((entry) => entry.used > 0).map((entry) => urlKey(entry.url)));
  const texts = sentencesOf(row.body_md);
  // A free first page has no outside source, question pair or weekly plan by design, and states its own pages' figures without a link to each.
  if (pack?.first !== undefined) {
    const language = pack.locale?.language ?? "en", stated = traceableNumerals({ facts: ownPassages(pack).map((own) => own.text), queries: [], language });
    return { strong: "not asked", sourced: texts.every((text) => untraceableIn(text, stated, language).length === 0), pairs: "not asked", readable: readable(row, meta), best: "not asked" };
  }
  // A sentence stating a figure is a claim; the stored output numbers each sentence's source, `null` where it has none.
  const sourced = citations === null || citations.sentences.length !== texts.length ? null : texts.every((text, at) => !FIGURE_RE.test(text) || citations.sentences[at] !== null);
  // The writer copies the weekly plan's reason for the move it took onto the draft; none means the plan did not place it.
  return { strong: pack === null ? null : citedIndependent(pack.claims, (url) => cited.has(urlKey(url))) >= 2, sourced, pairs: readFaq(meta).length > 0, readable: readable(row, meta), best: typeof meta.why === "object" && meta.why !== null };
}

type Node = Record<string, unknown>;
const named = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
const dated = (value: unknown): boolean => typeof value === "string" && !Number.isNaN(Date.parse(value));

/** Whether the page as the hosted article renders it carries valid structured data for its type (FAQ where it has
 *  pairs), a description, the business's name, line and place where stored, and its dates; a draft not yet live is
 *  drawn on its scheduled day. */
export function readable(row: ScoredRow, meta: Record<string, unknown>): boolean {
  const at = new Date(`${row.published_day ?? row.scheduled_for}T00:00:00Z`), canonical = row.live_url ?? `https://${row.domain}/${row.id}`;
  const business = { ...identityOfRows({ domain: row.domain, profile: row.profile ?? undefined, market: row.market, removedClaims: row.removed_claims ?? [], mainSite: mainSiteOf(row.main_site) }), domain: row.domain };
  const faq = readFaq(meta), place = servesOf(business);
  const record = { opportunityId: row.id, targetQuery: row.title ?? "", measuredOn: null, liveUrl: canonical };
  const page: HostedPage = { publicationId: row.id, siteId: row.id, slug: row.id, title: row.title ?? "", heading: readHeading(meta), locale: measuredLocale(meta.pack ?? {}), description: readDescription(meta), publisher: { name: row.domain, category: null, timeZone: "UTC" }, byline: null, offering: meta.contentType === "offering", publishedAt: at, firstPublishedAt: at, liveUrl: canonical, record, bodyMd: row.body_md, faq, grounded: null, made: null };
  const resolved: Resolved = { page, canonical, others: [], business };
  const html = readingIn(() => renderToStaticMarkup(createElement(Fragment, null, createElement(ArticleHead, { resolved }), createElement(HostedArticle, { resolved }))));
  try {
    const nodes = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].flatMap(([, json]) => {
      const data = JSON.parse(json!) as Node;
      return (data["@graph"] as Node[] | undefined) ?? [data];
    });
    const main = nodes.find((node) => node["@type"] === "BlogPosting" || node["@type"] === "WebPage"), publisher = main?.publisher as Node | undefined;
    const asked = nodes.find((node) => node["@type"] === "FAQPage");
    return (
      main !== undefined && named(main.headline ?? main.name) && dated(main.datePublished) && dated(main.dateModified) && publisher?.name === business.name &&
      (business.line === null || publisher.description === business.line) && (place === null || (publisher?.areaServed as Node | undefined)?.name === place) &&
      (faq.length === 0 || (Array.isArray(asked?.mainEntity) && asked.mainEntity.length > 0)) &&
      /<meta name="description" content="[^"]+"/.test(html)
    );
  } catch {
    return false;
  }
}

const JUDGE_TOOL: Anthropic.Tool = {
  name: "scorecard",
  description: "Answer the four questions about the page.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "boolean", description: "The title is a specific question or need a buyer would put to an AI assistant or a search engine, not a generic topic." },
      business: { type: "boolean", description: "The page is grounded in this business's own profile and offer, and presents the business where a buyer would expect it." },
      matches: { type: "boolean", description: "Every outside claim the page makes says what its source's quoted passage says, and cites the party that published it first-hand (a business for its own offer, a figure's original publisher), or else the most trusted listed source that states it." },
      pairs: { type: "boolean", description: "Each of the page's question-and-answer pairs answers its question in the answer's first sentence." },
      why: { type: "string", description: "One sentence on any no." },
    },
    required: ["title", "business", "matches", "pairs", "why"],
  },
};
const MAX_TOKENS = 600;

export function judgePrompt(row: ScoredRow, pack: ContextPack | null): string {
  const b = pack?.business;
  return [
    `The business: ${b?.name ?? row.domain} (${row.domain}), ${b?.category ?? "category unknown"}.`,
    ...(pack?.fitFact === undefined ? [] : [`What it sells, in its own words: ${pack.fitFact.passage}`]),
    "",
    "The sources the page was written from, each passage word for word, the business's own website first:",
    ...ownPassages(pack).map((own) => `- ${own.url}: ${own.text}`),
    ...(pack?.claims ?? []).map((claim) => `- ${claim.url}: ${claim.passage}`),
    "",
    `=== THE PAGE: ${row.title ?? ""}`,
    row.body_md.trim(),
    "",
    "=== ITS QUESTIONS AND ANSWERS",
    ...readFaq((row.meta ?? {}) as Record<string, unknown>).map((pair) => `Q: ${pair.question}\nA: ${pair.answer}`),
  ].join("\n");
}

/** The judge may spend up to the cap: a call whose most it could cost would cross it is never made. */
export const mayCall = (spent: number, most: number, capCents: number): boolean => spent + most <= capCents;

async function judge(row: ScoredRow, ledger: { spent: number; capCents: number }): Promise<[Answer, Answer, Answer, Answer, string]> {
  const pack = readPack(row.meta), prompt = judgePrompt(row, pack), binding = tierBinding("writer");
  if (!mayCall(ledger.spent, costCentsFor("writer", Math.ceil(prompt.length / 3), MAX_TOKENS), ledger.capCents)) return [null, null, null, null, "cap reached"];
  const message = await new Anthropic({ apiKey: binding.apiKey, timeout: 180_000, maxRetries: 2 }).messages.create({
    model: binding.modelId,
    max_tokens: MAX_TOKENS,
    // As `llm()` asks the tier: its effort or thinking where its model cannot turn thinking off, else thinking off.
    ...(binding.thinking !== undefined ? { thinking: { type: binding.thinking } as unknown as Anthropic.ThinkingConfigParam } : binding.effort !== undefined ? { output_config: { effort: binding.effort } } : { thinking: { type: "disabled" as const } }),
    tools: [JUDGE_TOOL],
    tool_choice: binding.forcesTool ? { type: "tool", name: JUDGE_TOOL.name } : { type: "auto" },
    messages: [{ role: "user", content: prompt }],
  });
  const cents = costCentsFor("writer", message.usage.input_tokens, message.usage.output_tokens);
  ledger.spent += cents;
  appendSpend({ script: "panel-score", source: `anthropic/${binding.modelId}`, cents, domain: row.domain });
  const use = message.content.find((block) => block.type === "tool_use"), input = use?.type === "tool_use" ? (use.input as Record<string, unknown>) : {};
  const yes = (value: unknown): Answer => (typeof value === "boolean" ? value : null);
  return [yes(input.title), yes(input.business), yes(input.matches), yes(input.pairs), String(input.why ?? "")];
}

/** The owner's marks, one line a page: its number and good or bad. */
export function readMarks(text: string): Map<number, boolean> {
  return new Map([...text.matchAll(/^\s*(\d+)\D+?\b(good|bad)\b/gimu)].map(([, n, mark]) => [Number(n), mark!.toLowerCase() === "good"]));
}

// The owner opens a draft that never went live in production's app; the run's own bindings point at no app.
export const linkOf = (row: ScoredRow): string => row.live_url ?? `https://reachkit.app/app/draft/${encodeURIComponent(row.id)}`;

const mark = (answer: Answer): string => (answer === null ? "?" : answer === "not asked" ? answer : answer ? "yes" : "no");

/** How the public card names a site: its kind of business and an id prefix, never its domain. */
export const siteOf = (row: ScoredRow): string => `${row.category?.trim() || "kind unknown"} ${(row.site_id ?? createHash("sha256").update(row.domain).digest("hex")).slice(0, 8)}`;

/** The judge's order: each site's first page, then each one's second, so a cap that runs out leaves every site sampled. */
export function evenly(rows: readonly ScoredRow[]): ScoredRow[] {
  const turn = new Map<string, number>(), nth = rows.map((row) => {
    const n = turn.get(siteOf(row)) ?? 0;
    turn.set(siteOf(row), n + 1);
    return n;
  });
  return rows.map((row, at) => ({ row, n: nth[at]! })).sort((a, b) => a.n - b.n).map(({ row }) => row);
}

export async function score(o: { file: string; capCents: number; judge: boolean; marks: string | null; list: boolean; say?: (line: string) => void }): Promise<number> {
  const say = o.say ?? console.log, rows = JSON.parse(readFileSync(o.file, "utf8")) as ScoredRow[];
  if (o.list) {
    rows.forEach((row, at) => say(`${at + 1} ${linkOf(row)}`));
    return 0;
  }
  const ledger = { spent: 0, capCents: o.capCents }, verdicts: (boolean | null)[] = [], judged = new Map<ScoredRow, Awaited<ReturnType<typeof judge>>>();
  for (const row of o.judge ? evenly(rows) : []) judged.set(row, await judge(row, ledger));
  const tallied = [...QUESTIONS, "claims sourced (code)", "pairs present (code)"], groups = new Map<string, { pages: number; good: number; yes: number[]; asked: number[] }>();
  // The table names no site: `--list` is the private file that maps each number to its page.
  say(`| # | site | ${QUESTIONS.join(" | ")} | verdict | why |`);
  say(`|${" --- |".repeat(QUESTIONS.length + 4)}`);
  for (const [at, row] of rows.entries()) {
    const [title, business, matches, pairs, why] = judged.get(row) ?? [null, null, null, null, o.judge ? "cap reached" : "not judged"];
    const code = counted(row);
    const answers = [title, business, code.strong, both(code.sourced, matches), both(code.pairs, pairs), code.readable, code.best];
    const verdict = answers.includes(false) ? false : answers.includes(null) ? null : true;
    verdicts.push(verdict);
    for (const key of ["all sites", `kind: ${siteOf(row).replace(/ \S+$/, "")}`, `site: ${siteOf(row)}`]) {
      const group = groups.get(key) ?? { pages: 0, good: 0, yes: tallied.map(() => 0), asked: tallied.map(() => 0) };
      group.pages += 1;
      group.good += verdict === true ? 1 : 0;
      [...answers, code.sourced, code.pairs].forEach((answer, n) => {
        group.yes[n]! += answer === true ? 1 : 0;
        group.asked[n]! += answer === "not asked" ? 0 : 1;
      });
      groups.set(key, group);
    }
    // Claims and pairs show the code's half, then the judge's.
    const cells = answers.map((answer, n) => (n === 3 ? `${mark(code.sourced)}/${mark(matches)}` : n === 4 && answer !== "not asked" ? `${mark(code.pairs)}/${mark(pairs)}` : mark(answer)));
    say(`| ${at + 1} | ${siteOf(row)} ${row.scheduled_for}${row.test ? " test" : ""} | ${cells.join(" | ")} | ${verdict === null ? "unknown" : verdict ? "good" : "bad"} | ${why} |`);
  }
  // A question's count is its yes answers of the pages it was asked of.
  say(`\n| group | pages | good | ${tallied.join(" | ")} |\n|${" --- |".repeat(tallied.length + 3)}`);
  for (const [key, group] of groups) say(`| ${key} | ${group.pages} | ${group.good} | ${group.yes.map((yes, n) => `${yes}/${group.asked[n]}`).join(" | ")} |`);
  say(`\n${verdicts.filter((v) => v === true).length} of ${rows.length} good. Judge spent ${cents(ledger.spent)} of ${o.capCents}¢.`);
  const marks = o.marks !== null && existsSync(o.marks) ? readMarks(readFileSync(o.marks, "utf8")) : new Map<number, boolean>();
  if (marks.size === 0) {
    say("uncalibrated: no owner marks.");
    return 0;
  }
  const disagree = [...marks].filter(([n, good]) => verdicts[n - 1] !== undefined && verdicts[n - 1] !== good);
  const agree = [...marks].filter(([n, good]) => verdicts[n - 1] === good).length;
  say(`Agrees with the owner on ${agree} of ${marks.size}.`);
  for (const [n, good] of disagree) say(`  ${n}: owner ${good ? "good" : "bad"}, scorecard ${verdicts[n - 1] === null ? "unknown" : verdicts[n - 1] ? "good" : "bad"}`);
  return 0;
}
