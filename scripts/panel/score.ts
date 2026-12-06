// scripts/panel/score.ts — `npm run panel -- --score <pages.json>`: whether a week's pages are good. Seven yes/no
// questions a page (owner, 2026-12-06, #3741 ruling 1): four counted from the stored row at 0¢, three asked of one
// judge call at the writer tier; a page is good when all seven are yes. It reads an export of stored rows (`--select`
// prints the read-only query), so it holds no production key, and it never writes a row.
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync } from "node:fs";
import { CAPS } from "@/lib/config/constants";
import { readCitations, runsOf, sentencesIn } from "@/lib/generate/citations";
import { readPack, type ContextPack } from "@/lib/generate/pipeline/pack";
import { aged, ageDays } from "@/lib/generate/pipeline/claims";
import { costCentsFor, tierBinding } from "@/lib/llm/tiers";
import { inlineText, parseMarkdown } from "@/lib/publish/render/markdown";
import { appendSpend } from "../spend-log.mjs";

/** One exported row: a test site's draft and its first live publication's day in the site's own time zone. */
export interface ScoredRow {
  id: string;
  domain: string;
  title: string | null;
  body_md: string;
  meta: unknown;
  scheduled_for: string;
  cost_cents: number;
  live_url: string | null;
  published_day: string | null;
}

/** The read-only export, run by the coordinator: every test site's written drafts of the last `days` days. */
export const selectSql = (days: number): string =>
  `select coalesce(json_agg(p order by p.scheduled_for, p.id), '[]') from (select d.id, s.domain, d.title, d.body_md, d.meta, d.scheduled_for, d.cost_cents, pu.live_url, (pu.published_at at time zone coalesce(s.timezone, 'UTC'))::date as published_day from drafts d join sites s on s.id = d.site_id left join lateral (select live_url, published_at from publications where draft_id = d.id and published_at is not null order by published_at limit 1) pu on true where s.is_test and d.body_md is not null and d.scheduled_for between current_date - ${Math.floor(days)} and current_date - 1) p;`;

export const QUESTIONS = ["strong sources", "claims sourced", "on its day", "under DRAFT_C", "about the offer", "claims match", "worth reading"] as const;
type Answer = boolean | null;

/** The independent kinds of source a page is strong on: the claims call's label where it gave one, else the address tier. */
const STRONG_LABEL = new Set(["official", "publication", "study"]), STRONG_TIER = new Set(["primary", "original", "publication"]);
/** The owner's recency line: a figure over twelve months old gives way to a newer one (2026-11-22). */
const WINDOW_D = 365;
const FIGURE_RE = /\p{N}/u;

const sentencesOf = (body: string): string[] => runsOf(parseMarkdown(body)).flatMap(({ run }) => sentencesIn(run).map((sentence) => inlineText(sentence)));

/** Questions 1 to 4, from the row alone: the same row always gives the same answers. */
export function counted(row: ScoredRow): [Answer, Answer, Answer, Answer] {
  const pack = readPack(row.meta), citations = readCitations(row.meta);
  const cited = new Set((citations?.entries ?? []).filter((entry) => entry.used > 0 && entry.kind === "public").map((entry) => entry.url));
  const strong = new Set(
    (pack?.claims ?? [])
      .filter((claim) => cited.has(claim.url))
      .filter((claim) => (claim.judged?.source === undefined ? STRONG_TIER.has(claim.tier ?? "other") && claim.offSubject !== true : STRONG_LABEL.has(claim.judged.source) && claim.judged.onSubject === true))
      .filter((claim) => (ageDays(aged(claim).ageAt, new Date(pack!.builtAt)) ?? Infinity) <= WINDOW_D)
      .map((claim) => claim.url)
  );
  const texts = sentencesOf(row.body_md);
  // A sentence stating a figure is a claim; the stored output numbers each sentence's source, `null` where it has none.
  const sourced = citations === null || citations.sentences.length !== texts.length ? null : texts.every((text, at) => !FIGURE_RE.test(text) || citations.sentences[at] !== null);
  return [pack === null ? null : strong.size >= 2, sourced, row.published_day === row.scheduled_for, Number(row.cost_cents) <= CAPS.DRAFT_C];
}

const JUDGE_TOOL: Anthropic.Tool = {
  name: "scorecard",
  description: "Answer the three questions about the page.",
  input_schema: {
    type: "object",
    properties: {
      offer: { type: "boolean", description: "The page is about what this business sells, for someone who might buy it." },
      matches: { type: "boolean", description: "Every claim the page makes from a source says what that source's quoted passage says." },
      worth: { type: "boolean", description: "A buyer who searched the page's subject would find it worth reading to the end." },
      why: { type: "string", description: "One sentence on any no." },
    },
    required: ["offer", "matches", "worth", "why"],
  },
};
const MAX_TOKENS = 600;

export function judgePrompt(row: ScoredRow, pack: ContextPack | null): string {
  const b = pack?.business;
  return [
    `The business: ${b?.name ?? row.domain} (${row.domain}), ${b?.category ?? "category unknown"}.`,
    ...(pack?.fitFact === undefined ? [] : [`What it sells, in its own words: ${pack.fitFact.passage}`]),
    ...(pack?.facts ?? []).slice(0, 5).map((fact) => `- ${fact.passage}`),
    "",
    "The sources the page was written from, each passage word for word:",
    ...(pack?.claims ?? []).map((claim) => `- ${claim.url}: ${claim.passage}`),
    "",
    `=== THE PAGE: ${row.title ?? ""}`,
    row.body_md.trim(),
  ].join("\n");
}

/** The judge may spend up to the cap: a call whose most it could cost would cross it is never made. */
export const mayCall = (spent: number, most: number, capCents: number): boolean => spent + most <= capCents;

async function judge(row: ScoredRow, ledger: { spent: number; capCents: number }): Promise<[Answer, Answer, Answer, string]> {
  const pack = readPack(row.meta), prompt = judgePrompt(row, pack), binding = tierBinding("writer");
  if (!mayCall(ledger.spent, costCentsFor("writer", Math.ceil(prompt.length / 3), MAX_TOKENS), ledger.capCents)) return [null, null, null, "cap reached"];
  const message = await new Anthropic({ apiKey: binding.apiKey, timeout: 180_000, maxRetries: 2 }).messages.create({
    model: binding.modelId,
    max_tokens: MAX_TOKENS,
    // A forced tool and thinking do not go together on this tier.
    thinking: { type: "disabled" },
    tools: [JUDGE_TOOL],
    tool_choice: { type: "tool", name: JUDGE_TOOL.name },
    messages: [{ role: "user", content: prompt }],
  });
  const cents = costCentsFor("writer", message.usage.input_tokens, message.usage.output_tokens);
  ledger.spent += cents;
  appendSpend({ script: "panel-score", source: `anthropic/${binding.modelId}`, cents, domain: row.domain });
  const use = message.content.find((block) => block.type === "tool_use"), input = use?.type === "tool_use" ? (use.input as Record<string, unknown>) : {};
  const yes = (value: unknown): Answer => (typeof value === "boolean" ? value : null);
  return [yes(input.offer), yes(input.matches), yes(input.worth), String(input.why ?? "")];
}

/** The owner's marks, one line a page: its number and good or bad. */
export function readMarks(text: string): Map<number, boolean> {
  return new Map([...text.matchAll(/^\s*(\d+)\D+?\b(good|bad)\b/gimu)].map(([, n, mark]) => [Number(n), mark!.toLowerCase() === "good"]));
}

// The owner opens a draft that never went live in production's app; the run's own bindings point at no app.
export const linkOf = (row: ScoredRow): string => row.live_url ?? `https://reachkit.app/app/draft/${encodeURIComponent(row.id)}`;

const mark = (answer: Answer): string => (answer === null ? "?" : answer ? "yes" : "no");

export async function score(o: { file: string; capCents: number; judge: boolean; marks: string | null; list: boolean; say?: (line: string) => void }): Promise<number> {
  const say = o.say ?? console.log, rows = JSON.parse(readFileSync(o.file, "utf8")) as ScoredRow[];
  if (o.list) {
    rows.forEach((row, at) => say(`${at + 1} ${linkOf(row)}`));
    return 0;
  }
  const ledger = { spent: 0, capCents: o.capCents }, verdicts: (boolean | null)[] = [];
  say(`| # | page | ${QUESTIONS.join(" | ")} | verdict | why |`);
  say(`|${" --- |".repeat(QUESTIONS.length + 4)}`);
  for (const [at, row] of rows.entries()) {
    const [o5, o6, o7, why] = o.judge ? await judge(row, ledger) : [null, null, null, "not judged"];
    const answers = [...counted(row), o5, o6, o7];
    const verdict = answers.includes(false) ? false : answers.includes(null) ? null : true;
    verdicts.push(verdict);
    say(`| ${at + 1} | ${row.domain} ${row.scheduled_for} ${linkOf(row)} | ${answers.map(mark).join(" | ")} | ${verdict === null ? "unknown" : verdict ? "good" : "bad"} | ${why} |`);
  }
  say(`\n${verdicts.filter((v) => v === true).length} of ${rows.length} good. Judge spent ${ledger.spent.toFixed(2)}¢ of ${o.capCents}¢.`);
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
