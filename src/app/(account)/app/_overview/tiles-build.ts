// SPEC §4 *Overview's four tiles* — the one function behind each tile and its detail. It returns the
// tiles with the list models their details render, so a tile, its detail's card and its list are
// counted once, from the same rows. Pure: stored reads in, the whole model out.
import { ANSWER_RATE_WEEKS } from "@/lib/config/constants";
import type { ContentModel, PublishedRead } from "@/lib/measure/published";
import type { AnswerQuestion } from "./answers-model";
import { aiPagesFor, type AiPages } from "./ai-pages";
import { googlePagesOf, type GooglePages } from "./google-pages";
import { questionsAsked } from "@/lib/market/prompts/rate";
import type { Visits } from "@/lib/publish/reads/visits";
import { aiAnswersOf, aiWindowOf, newSince, resultsOf, serpReadOf, type AiAnswers, type GoogleConsole, type PageResult, type PageTotals, type TilePage, type TilePass, type TilesModel } from "@/lib/measure/results";

/** The tiles, and the models of the lists they open: Pages Live's, On Google's and the AI tile's, each in the one order `resultsOf` ranks by. */
export interface TilesView extends TilesModel {
  pages: ContentModel;
  google: GooglePages;
  ai: AiPages | null;
  /** The tracked questions' answers, which the Competitors view counts; `null` where none was read. */
  answers: AiAnswers | null;
  /** How many tracked questions the latest pass asked AI; `null` where it asked none. */
  asked: number | null;
  /** The first live page's go-live, as the Pages tile counts it. */
  firstLive: Date | null;
  /** Each live page's figures and their totals (`resultsOf`). */
  results: { rows: readonly PageResult[]; totals: PageTotals };
  /** The site's visits, which Pages Live's source strip reads. */
  visits: Visits | null;
  now: Date;
}

export function buildTiles(a: {
  published: PublishedRead;
  passes: readonly TilePass[];
  rows: readonly TilePage[];
  visits: Visits | null;
  /** The latest asking of each page's question, for the AI list's per-engine marks. */
  pageQuestions: readonly AnswerQuestion[];
  /** The site's domain, which a stored answer's mention is read against. */
  domain: string;
  /** The site's Search Console property; `null` where it has none. */
  gsc: GoogleConsole | null;
  week: string;
}): TilesView | null {
  const results = resultsOf(a);
  if (results === null) return null;
  const { model, pages, visits, start, firstLive } = results;
  const now = a.published.now;
  const latest = [...a.passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart)).at(-1);
  const window = latest === undefined ? null : aiWindowOf(a.passes, a.rows, latest.weekStart);
  const read = visits === null ? [] : visits.aiRead;
  const aiPages = aiPagesFor(pages.pages, a.pageQuestions, now, { weeks: ANSWER_RATE_WEEKS, asked: [...(window?.asked ?? [])], answered: [...(window?.answered ?? [])], linked: [...(window?.linked ?? [])], mentioned: [...(window?.mentioned ?? [])] }, read);
  const order = new Map(results.rows.map((row, i) => [row.id, i]));
  const listed = [...pages.pages].sort((x, y) => (order.get(x.id) ?? order.size) - (order.get(y.id) ?? order.size));
  const google = googlePagesOf(listed, now, serpReadOf(a.passes, a.rows), a.gsc, start, newSince(a.passes));
  const ai = aiPages === null ? null : { ...aiPages, rows: listed.flatMap((page) => aiPages.rows.filter((row) => row.id === page.id)) };
  return { ...model, pages: { ...pages, pages: listed }, google, ai, answers: latest === undefined ? null : aiAnswersOf(a.passes, latest.weekStart, a.domain), asked: latest === undefined ? null : questionsAsked({ prompts: latest.prompts ?? null, pageQuestions: latest.report.pageQuestions }), results: { rows: results.rows, totals: results.totals }, firstLive, visits, now };
}
