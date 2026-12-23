// The AI answers a weekly pass paid for and stopped waiting for (`TIMING.paidPassAskReserveS` before its ceiling), read after it: the tracked prompts' and the page questions'.
// The vendor still finishes those billed tasks and reading one is free, so the ledger row keeps the task id and a job step of its own reads them
// before the week's topics are derived. It buys nothing. A question's SERP that was not ready is read the same way by `finishLateSerps`, which re-scores.
import { PROMPT_ENGINES } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { askedIn } from "@/lib/locale/place";
import { readPromptAnswer } from "@/lib/market/prompts/answer";
import { promptSiteName } from "@/lib/market/prompts/names";
import type { MarketAiAnswer } from "@/lib/market/views";
import { localeOfReport, readStoredReport, type PageQuestionRow, type PageQuestionsSection, type PromptAnswer, type PromptEngine, type PromptsSection, type StoredReport } from "../report";
import { invalidateReport } from "../report-cache";
import { withLateAnswer, type LateReading } from "../sections";
import { writeReport } from "../store";

/** A ledger row of an ask that was posted, billed and left in the queue. */
export interface LateRow {
  readonly id: string;
  readonly source: string;
  readonly cache_key: string;
  readonly payload: unknown;
}

/** One of those rows as the ask it was: a tracked prompt's run, or a page's question as the battery asked it. */
export type LateAsk = { readonly rowId: string; readonly taskId: string; readonly engine: PromptEngine } & (
  | { readonly promptId: string; readonly run: number }
  | { readonly question: string }
);

type Asked = Pick<StoredReport, "prompts" | "pageQuestions" | "locale">;
type Place = NonNullable<StoredReport["locale"]>["place"];

const same = (a: Pick<PromptAnswer, "promptId" | "engine" | "run">, b: Pick<PromptAnswer, "promptId" | "engine" | "run">) =>
  a.promptId === b.promptId && a.engine === b.engine && a.run === b.run;

/** A page question as the pass put it to the engines. */
const questionOf = (row: PageQuestionRow, place: Place): string => askedIn(row.question.wording.text, place);

/**
 * The rows that are asks of this report's and have no answer on it yet. A
 * row's key begins with the words asked and ends with its run (`ai.ts`), so
 * nothing is stored twice to find it. Only a tracked prompt's key holds a day,
 * which tells it from a page question in the same words.
 */
export function lateAsksOf(report: Asked, rows: readonly LateRow[], sources: Readonly<Record<PromptEngine, string>>): LateAsk[] {
  const asks: LateAsk[] = [];
  for (const row of rows) {
    const engine = PROMPT_ENGINES.find((name) => sources[name] === row.source);
    const taskId = (row.payload as { taskId?: unknown } | null)?.taskId;
    if (engine === undefined || typeof taskId !== "string" || taskId === "") continue;
    const asked = (words: string): boolean => row.cache_key.startsWith(`${words}|`);
    const base = { rowId: row.id, taskId, engine };
    if (row.cache_key.includes("|asof:")) {
      // ChatGPT is asked the prompt's question where it has one (`askTheTrackedPrompts`).
      const prompt = report.prompts?.asked.find((each) => asked(engine === "chatgpt" ? (each.question ?? each.text) : each.text));
      if (prompt === undefined) continue;
      const ask = { ...base, promptId: prompt.id, run: Number(/\|run:(\d+)$/.exec(row.cache_key)?.[1] ?? 1) };
      if (report.prompts?.answers.some((answer) => same(answer, ask)) || asks.some((other) => "promptId" in other && same(other, ask))) continue;
      asks.push(ask);
      continue;
    }
    const page = report.pageQuestions?.rows.find(
      (each) => asked(questionOf(each, report.locale?.place)) && each.engines.some((held) => held.engine === engine && held.cell.kind === "unmeasured")
    );
    if (page === undefined) continue;
    const question = questionOf(page, report.locale?.place);
    if (!asks.some((other) => "question" in other && other.question === question && other.engine === engine)) asks.push({ ...base, question });
  }
  return asks;
}

/** The section with the late answers on it. An ask is never counted twice. */
export function withLateAnswers(section: PromptsSection, late: readonly PromptAnswer[]): PromptsSection {
  const answers = [...section.answers];
  for (const answer of late) if (!answers.some((held) => same(held, answer))) answers.push(answer);
  return { ...section, answers };
}

interface LatePageAnswer {
  readonly question: string;
  readonly engine: PromptEngine;
  readonly answer: MarketAiAnswer;
}

/** The page questions with the late answers in their columns, wherever a page asked those words. */
function withLatePageAnswers(section: PageQuestionsSection, late: readonly LatePageAnswer[], place: Place, reading: LateReading): PageQuestionsSection {
  const rows = section.rows.map((row) =>
    late.filter((each) => each.question === questionOf(row, place)).reduce((held, each) => withLateAnswer(held, each.engine, each.answer, reading), row)
  );
  return { ...section, rows };
}

interface Result<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface Query<T> extends PromiseLike<Result<T>> {
  select(columns: string): Query<T>;
  eq(column: string, value: string): Query<T>;
  in(column: string, values: readonly string[]): Query<T>;
  not(column: string, operator: string, value: null): Query<T>;
}

function table<T>(name: string): Query<T> {
  return (dbAdmin() as unknown as { from(table: string): Query<T> }).from(name);
}

function isSection(value: unknown): value is PromptsSection {
  if (typeof value !== "object" || value === null) return false;
  const section = value as Record<string, unknown>;
  return Array.isArray(section.asked) && Array.isArray(section.answers) && typeof section.siteName === "string";
}

function pageSectionOf(report: Record<string, unknown>): PageQuestionsSection | null {
  const section = report.pageQuestions as PageQuestionsSection | null | undefined;
  return Array.isArray(section?.rows) ? section : null;
}

async function readRawReport(scanId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await table<{ report: Record<string, unknown> | null }>("scans").select("report").eq("id", scanId);
  if (error !== null) throw new Error(error.message);
  return data?.[0]?.report ?? null;
}

/** What one round of reading came to. `left` is the asks still queued. */
export interface Collected {
  readonly asks: number;
  readonly answered: number;
  readonly left: number;
}

/** Reads and writes of the report before a round gives up: a re-score writes each scan once a run, so a second is rare. */
const WRITE_ATTEMPTS = 3;

const NOTHING: Collected = Object.freeze({ asks: 0, answered: 0, left: 0 });

/**
 * Reads the pass's queued AI answers until `untilMs`, stores
 * each on its ledger row and on the report. Never throws: the week is told either way.
 */
export async function collectLateAnswers(a: {
  scanId: string;
  siteId: string;
  domain: string;
  untilMs: number;
}): Promise<Collected> {
  try {
    const { AI_ANSWER_SOURCES, collectAiAnswer } = await import("@/lib/vendors/dataforseo/ai");
    const { data, error } = await table<LateRow>("fetches")
      .select("id, source, cache_key, payload")
      .eq("scan_id", a.scanId)
      .in("source", Object.values(AI_ANSWER_SOURCES))
      .not("payload->>taskId", "is", null);
    if (error !== null) throw new Error(error.message);
    if (data === null || data.length === 0) return NOTHING;

    const first = await readRawReport(a.scanId);
    if (first === null) return NOTHING;
    const section = isSection(first.prompts) ? first.prompts : undefined;
    const { locale } = first as Partial<StoredReport>;
    const place = locale?.place;
    const asks = lateAsksOf({ prompts: section, pageQuestions: pageSectionOf(first), locale }, data, AI_ANSWER_SOURCES);
    if (asks.length === 0) return NOTHING;

    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const market = (await readSiteMarket(a.siteId))?.stored.current ?? null;
    // The language the prompts were asked in, as the pass stored it.
    const language = localeOfReport(readStoredReport(first)).language;
    const { readSiteProfile } = await import("@/lib/site-profile/store");
    const { readServedPages } = await import("@/lib/known-content/ours");
    const profile = await readSiteProfile(a.domain);
    const pages = await readServedPages(a.siteId, profile?.inventory);
    const siteName = promptSiteName(profile?.siteName ?? null, a.domain);

    const late: PromptAnswer[] = [];
    const latePages: LatePageAnswer[] = [];
    const settled: { rowId: string; payload: unknown }[] = [];
    let left = 0;
    await Promise.all(
      asks.map(async (ask) => {
        const got = await collectAiAnswer({ engine: ask.engine, taskId: ask.taskId, untilMs: a.untilMs });
        if (got.kind === "pending") {
          left += 1;
          return;
        }
        settled.push({
          rowId: ask.rowId,
          payload:
            got.kind === "answer"
              ? got.rows
              : { vendorFailure: got.failure, endpoint: AI_ANSWER_SOURCES[ask.engine], billed: true },
        });
        if ("question" in ask) {
          // An engine that answered nothing is read too: the cell says so, never "not measured".
          if (got.kind === "answer") latePages.push({ question: ask.question, engine: ask.engine, answer: got.rows[0] ?? { answered: false, citedDomains: [] } });
          return;
        }
        const answer = got.kind === "answer" ? got.rows[0] : undefined;
        if (section === undefined || answer === undefined || !answer.answered) return;
        const reading = readPromptAnswer({
          text: answer.text,
          citedDomains: answer.citedDomains,
          citedUrls: answer.citedUrls ?? [],
          ownDomain: a.domain,
          siteName: section.siteName,
          rivals: market?.rivals ?? [],
          language,
          town: place?.name,
          pages,
        });
        late.push({
          promptId: ask.promptId,
          engine: ask.engine,
          run: ask.run,
          named: reading.named,
          linked: reading.linked,
          ownUrls: reading.ownUrls,
          rivals: reading.rivals,
          ...(reading.alternatives.length === 0 ? {} : { alternatives: reading.alternatives }),
          ...(reading.cited.length === 0 ? {} : { cited: reading.cited }),
          ...(reading.states.length === 0 ? {} : { states: reading.states }),
          ...(reading.possiblyOther ? { possiblyOther: true as const } : {}),
        });
      })
    );

    if (late.length + latePages.length > 0) {
      // Read again: the wait above is minutes long. A re-score that lands before the write is read and merged onto, never undone.
      let report: Record<string, unknown> | null = null;
      for (let attempt = 1; report === null; attempt += 1) {
        const raw = await readRawReport(a.scanId);
        if (raw === null) throw new Error("the report is gone");
        const held = pageSectionOf(raw);
        const merged = {
          ...raw,
          ...(isSection(raw.prompts) ? { prompts: withLateAnswers(raw.prompts, late) } : {}),
          ...(held === null ? {} : { pageQuestions: withLatePageAnswers(held, latePages, place, { ownDomain: held.ownDomain, siteName, town: place?.name, rivals: market?.rivals ?? null }) }),
        };
        if (await writeReport(a.scanId, merged)) report = merged;
        else if (attempt === WRITE_ATTEMPTS) throw new Error("the report kept changing under the write");
      }
      invalidateReport(a.domain);
    }
    // After the report holds them: each row now says what its task came to,
    // so it is not read again, and an answer is served to a later ask of
    // the same day. A row this fails on is read again next round, and its
    // answer is not counted twice.
    const { storeCollected } = await import("@/lib/costs/ledger");
    await Promise.allSettled(settled.map((row) => storeCollected(row.rowId, row.payload)));
    const collected = { asks: asks.length, answered: late.length + latePages.length, left };
    console.log(JSON.stringify({ event: "weekly_late_answers", scanId: a.scanId, ...collected }));
    return collected;
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "weekly_late_answers_failed",
        scanId: a.scanId,
        because: error instanceof Error ? error.message : String(error),
      })
    );
    return NOTHING;
  }
}
