// SPEC §4 (plate O3) — the AI tile's detail below its head: one row per page an AI app
// read or whose question was asked in the window, a mark per engine asked, the page it belongs
// to and who else the answer named. A table from `md`, one row per question
// on a phone. "AI rank position", sentiment and a share of voice are never shown.
import type React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { ANSWER_RATE_WEEKS } from "@/lib/config/constants";
import { copy } from "@/lib/presentation/copy";
import { ownCased } from "@/lib/presentation/page-title";
import { renderQuestion } from "@/lib/presentation/generated";
import type { AnswerEngine } from "@/lib/opportunities/types";
import { ENGINE_LABEL } from "../_shell/page-target-words";
import { formatShortDay } from "../_shell/format";
import { AI_MARK, type AiMark } from "./ai-mark";
import type { AiQuestionRow, AiQuestions } from "./ai-pages";
import { rowClass } from "./frame";
import { Dash } from "./GoogleTab";
import type { Tile } from "@/lib/measure/results";
import { formatCount } from "./present";
import { ShowAll } from "./ShowAll";

const INK = "text-base-content/70";

/** The head's lead: the tile's figure where it was counted, and its mentions where there is one; none where there is neither. */
export function aiLead(tile: Tile | undefined): string | null {
  const said = tile?.mentioned;
  const read = tile?.n == null || tile.of.kind !== "count" ? null : copy("overview.ai.lead.read", { r: formatCount(tile.n), m: formatCount(tile.of.m) });
  const mentioned = !said?.k ? null : copy("overview.ai.lead.mentioned", { k: formatCount(said.k), n: formatCount(said.n), weeks: formatCount(ANSWER_RATE_WEEKS) });
  return [read, mentioned].filter((line) => line !== null).join(" ") || null;
}

export function Mark(p: { mark: AiMark }): React.JSX.Element {
  const { icon: Icon, key } = AI_MARK[p.mark];
  return (
    <span className="inline-flex items-center gap-1" data-mark={p.mark}>
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      {copy(key)}
    </span>
  );
}

/** That an AI app read the page: what the tile above counts. */
function ReadByAi(): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-1" data-testid="ai-read">
      <Sparkles className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      {copy("overview.tile.ai.name")}
    </span>
  );
}

/** A page with no AI answer read in the window: that an AI app read it, where one did, and the day of its next check, where the next pass asks its question. */
export function Unasked(p: { read: boolean; isNew: boolean; due: string }): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {p.read ? <ReadByAi /> : null}
      <span className={`text-xs ${INK}`}>{p.isNew ? copy("overview.ai.unasked.new", { date: p.due }) : copy("overview.ai.unasked", { weeks: formatCount(ANSWER_RATE_WEEKS) })}</span>
    </span>
  );
}

/** `shown` is a search the row already states, which is then not repeated. */
export function Question(p: { row: AiQuestionRow; timeZone: string; shown?: string | null }): React.JSX.Element {
  const { search, lastAsked } = p.row;
  const date = lastAsked === null ? null : formatShortDay(lastAsked, p.timeZone);
  const from = date === null ? search : p.shown === search ? copy("overview.ai.asked", { date }) : copy("overview.ai.from", { search, date });
  // The wording is shown only beside the search it came from.
  const pair = p.row.wording === null ? null : renderQuestion({ wording: p.row.wording, provenance: from });
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {pair === null ? null : <span className="line-clamp-2 font-semibold break-words">{ownCased(pair[0].text, [p.row.page.title])}</span>}
      <span className={`font-mono text-xs break-words ${INK}`}>{pair === null ? from : pair[1].text}</span>
    </span>
  );
}

function Page(p: { row: AiQuestionRow }): React.JSX.Element {
  const { page } = p.row;
  return page.href === null ? (
    <span className="break-words">{page.title}</span>
  ) : (
    <Link className="link link-hover link-primary break-words max-md:inline-flex max-md:min-h-11 max-md:items-center" href={page.href} prefetch={false}>
      {page.title}
    </Link>
  );
}

/** Who else the latest answer named; a report from before rivals were kept says it was not recorded, never "no one". */
function Also(p: { row: AiQuestionRow }): React.JSX.Element {
  const { rivals, lastAsked } = p.row;
  if (rivals === null)
    return <Dash sr={copy(lastAsked === null ? "overview.ai.unasked.sr" : "overview.ai.also.unrecorded.sr")} />;
  return <span className="break-words">{rivals.length === 0 ? copy("overview.ai.also.none") : rivals.join(" · ")}</span>;
}

const markOf = (row: AiQuestionRow, engine: AnswerEngine): AiMark => row.marks[engine] ?? "unchecked";

/** `fresh`: the pages live since the newest pass, which the next one asks about. */
export function AiQuestionsCard(p: { model: AiQuestions; all: boolean; due: Date; fresh: ReadonlySet<string>; timeZone: string }): React.JSX.Element {
  const { model, all, timeZone } = p;
  const due = formatShortDay(p.due, timeZone);
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid="ai-questions">
      <div className="hidden min-w-0 overflow-x-auto md:block">
        <table className="table">
          <caption className="sr-only">{copy("overview.ai.caption")}</caption>
          <thead className="text-base-content/70">
            <tr>
              <th scope="col" className="w-[31%]">{copy("overview.ai.col.question")}</th>
              {model.engines.map((engine) => (
                <th key={engine} scope="col">{copy(ENGINE_LABEL[engine])}</th>
              ))}
              <th scope="col">{copy("overview.ai.col.page")}</th>
              <th scope="col">{copy("overview.ai.col.also")}</th>
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row, i) => (
              <tr key={row.page.id} className={rowClass(i, all, true)} data-testid="ai-question">
                <td>
                  <Question row={row} timeZone={timeZone} />
                  {row.lastAsked === null ? <Unasked read={row.page.read} isNew={p.fresh.has(row.page.id)} due={due} /> : row.page.read ? <ReadByAi /> : null}
                </td>
                {model.engines.map((engine) => (
                  <td key={engine}>
                    {row.lastAsked === null ? <Dash sr={copy("overview.ai.unasked.sr")} /> : <Mark mark={markOf(row, engine)} />}
                  </td>
                ))}
                <td>
                  <Page row={row} />
                </td>
                <td>
                  <Also row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="list min-w-0 md:hidden" aria-label={copy("overview.ai.caption")}>
        {model.rows.map((row, i) => (
          <li key={row.page.id} className={`list-row min-w-0 ${rowClass(i, all)}`} data-testid="ai-question-card">
            <div className="flex min-w-0 flex-col gap-2">
              <Question row={row} timeZone={timeZone} />
              {row.lastAsked === null ? <Unasked read={row.page.read} isNew={p.fresh.has(row.page.id)} due={due} /> : row.page.read ? <ReadByAi /> : null}
              <ul className="flex min-w-0 flex-col gap-1 text-sm empty:hidden">
                {(row.lastAsked === null ? [] : model.engines).map((engine) => (
                  <li key={engine} className="flex min-w-0 flex-wrap items-center gap-x-1">
                    <span>{copy("overview.ai.engine", { engine: copy(ENGINE_LABEL[engine]) })}</span>
                    <Mark mark={markOf(row, engine)} />
                  </li>
                ))}
              </ul>
              <span className="flex min-w-0 flex-col text-sm">
                <span className={INK}>{copy("overview.ai.col.page")}</span>
                <Page row={row} />
              </span>
              <span className="flex min-w-0 flex-col text-sm">
                <span className={INK}>{copy("overview.ai.col.also")}</span>
                <Also row={row} />
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex min-w-0 justify-center p-3 empty:hidden">
        <Suspense fallback={null}>
          <ShowAll total={model.rows.length} label={copy("overview.detail.show-all.questions", { n: formatCount(model.rows.length) })} />
        </Suspense>
      </div>
    </section>
  );
}

/** No page's question asked yet: when the first one is. */
export function AiNone(p: { due: Date; timeZone: string }): React.JSX.Element {
  return (
    <p className={`max-w-prose ${INK}`} data-testid="ai-none">
      {copy("overview.ai.none", { date: formatShortDay(p.due, p.timeZone) })}
    </p>
  );
}
