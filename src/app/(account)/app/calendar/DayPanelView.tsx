// SPEC §7 *This week* — the pane a card opens: about half the screen beside
// the cards from `lg`, the whole screen with a Back below it.
//
//   a written or live page  its title, the existing actions, then the body
//                           as written, which scrolls inside the pane
//   a planned day           the search it goes after, when it goes live on its
//                           own, why it was chosen, the search, and what has
//                           been read for it; no control, as nothing is written
//   a day being written     its title and writing line, then the same three
//                           sections, and no control
//   any other day           its own lines, and no control
//
// Every word is the screen model's (`week-screen.ts`). The commands go to the
// publishing seam and every one answers: the stage moves on the press
// (`useOptimistic`), the seam's answer is a toast, and a refusal rolls back.
"use client";

import type React from "react";
import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { actionsFor, type DayCommand, type DestinationStanding } from "./actions";
import { DayStateBadge } from "./DayCard";
import { STAGE_OF } from "./stages";
import { COMMAND_TARGET, publishing } from "./publishing";
import { say } from "../../../_toast/say";
import { TakeDownControl } from "./TakeDown";
import { useWritable } from "../_shell/writable";
import { stopWords } from "./take-down-words";
import type { DayCell } from "./month";
import type { CardModel, PaneFact, PaneModel } from "./week-screen";
import type { Brief, ReasonRow } from "./brief";
import { SourcedBody } from "./PageSources";
import type { CalendarWords } from "./words";

/** This Week draws every stage. */
const ALL = "all" as const;
import type { State } from "@/lib/publish/types";

/** What each write says when it lands; a refusal says the one thing every refusal has in common. */
export const ANSWER_COPY_KEY = Object.freeze({
  skip: "calendar.answer.skip",
  veto: "calendar.answer.veto",
  regenerate: "calendar.answer.regenerate",
} as const satisfies Record<DayCommand, string>);

/** The writes the pane can ask for. All three are §9 edges and go to the state machine through the seam. */
export function ask(command: DayCommand, draftId: string): ReturnType<typeof publishing.skip> {
  if (command === "skip") return publishing.skip({ draftId });
  if (command === "veto") return publishing.veto({ draftId });
  return publishing.regenerate({ draftId });
}

/** The day's controls, from `actionsFor`: the one way in is primary, the live page opens in a new tab, a stop warns. */
function DayActions(p: {
  cell: DayCell;
  destination: DestinationStanding | null;
  onCommand: (command: DayCommand, draftId: string) => void;
  /** A write is in flight: every command is inert, so a second press cannot ask for an edge the page has left. */
  busy: boolean;
  pressed: DayCommand | null;
  /** A live page's own stop, which takes it off the site. */
  takeDown: string | null;
  /** Only the commands: a day with nothing written has nothing to open. */
  commandsOnly?: boolean;
  words: CalendarWords;
}): React.JSX.Element | null {
  const writable = useWritable();
  // Where nothing may be written only the links stay.
  const actions = actionsFor(p.cell, p.destination).filter((action) => (p.commandsOnly !== true || action.kind === "command") && (writable || action.kind === "link"));
  if (actions.length === 0 && (p.takeDown === null || !writable)) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="day-actions">
      {actions.map((action) => {
        if (action.kind === "link") {
          if (action.key === "calendar.action.view-live-page") {
            return (
              // eslint-disable-next-line local/no-plain-app-link -- the customer's live page, not a screen of the app
              <a
                key={action.key}
                href={action.href}
                target="_blank"
                rel="noopener"
                className="btn btn-primary min-h-11"
                data-testid={`day-action-${action.key}`}
              >
                <ExternalLink aria-hidden className="size-4" />
                {p.words[action.key]}
                <span className="sr-only"> {p.words["draft.live.new-tab"]}</span>
              </a>
            );
          }
          return (
            <Link
              key={action.key}
              href={action.href}
              className={`btn min-h-11 ${p.cell.page?.stage === "live" ? "btn-ghost" : "btn-primary"}`}
              data-testid={`day-action-${action.key}`}
            >
              {p.words[action.key]}
            </Link>
          );
        }
        const stop = action.command === "veto" || action.command === "skip";
        return (
          <button
            key={action.key}
            type="button"
            className={`btn btn-ghost min-h-11 ${stop ? "btn-warning" : ""}`}
            data-testid={`day-action-${action.key}`}
            disabled={p.busy}
            onClick={() => p.onCommand(action.command, action.draftId)}
          >
            {p.pressed === action.command ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
            {p.words[action.key]}
          </button>
        );
      })}
      {p.takeDown === null ? null : <TakeDownControl draftId={p.takeDown} mode="stop" words={stopWords(p.words)} />}
    </div>
  );
}

/** What Tab can reach inside the pane. */
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';

function Panel(p: {
  card: CardModel;
  cell: DayCell;
  date: string;
  host?: string | null;
  /** Opened by nobody (an absent `?day`): shown from `lg`, not below it. */
  hiddenOnPhone: boolean;
  /** The pane covers the list (a phone): focus moves to its Back on opening. */
  takesFocus: boolean;
  onClose: () => void;
  children: React.ReactNode;
  words: CalendarWords;
}): React.JSX.Element {
  const back = useRef<HTMLButtonElement>(null);
  const takesFocus = p.takesFocus;
  useEffect(() => {
    if (takesFocus) back.current?.focus();
  }, [takesFocus]);

  /** While the pane covers the screen, Tab wraps inside it rather than leaving for the document. */
  function wrap(event: React.KeyboardEvent<HTMLElement>): void {
    if (!takesFocus || event.key !== "Tab") return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) return;
    const at = document.activeElement;
    if (event.shiftKey ? at === first || !event.currentTarget.contains(at) : at === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
  return (
    <aside
      // Below `lg` the pane is the whole screen over the list, with its own Back; from `lg` it is the right column.
      className={`card card-border bg-base-100 fixed inset-0 z-50 min-w-0 overflow-y-auto rounded-none lg:static lg:z-auto lg:min-h-0 lg:overflow-hidden lg:rounded-box ${
        p.hiddenOnPhone ? "hidden lg:flex" : ""
      }`}
      data-testid="day-panel"
      data-implicit={p.hiddenOnPhone ? "" : undefined}
      onKeyDown={wrap}
    >
      {/* The body scrolls alone where there is room; a short screen scrolls the whole card. */}
      <div className="card-body min-w-0 gap-3 p-4 lg:min-h-0 lg:overflow-y-auto">
        <button ref={back} type="button" className="btn btn-ghost btn-sm self-start lg:hidden" data-testid="day-panel-close" onClick={p.onClose}>
          <ArrowLeft aria-hidden className="size-4" />
          {p.words["draft.back"]}
        </button>
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="day-head" aria-live="polite">
          <span className="num min-w-0 text-xs opacity-70">{p.date}</span>
          <DayStateBadge cell={p.cell} filter={ALL} words={p.words} />
          {p.host == null ? null : <span className="num ms-auto min-w-0 text-xs opacity-70 wrap-anywhere">{p.host}</span>}
        </div>
        {p.children}
      </div>
    </aside>
  );
}

export function DayPanelView(p: {
  card: CardModel;
  /** The page's body as written, rendered on the server. */
  body?: React.ReactNode;
  destination?: DestinationStanding | null;
  hiddenOnPhone?: boolean;
  /** The pane covers the list, so it takes the focus. */
  takesFocus?: boolean;
  onClose: () => void;
  words: CalendarWords;
}): React.JSX.Element {
  const { card } = p;
  const frame = { card, hiddenOnPhone: p.hiddenOnPhone ?? false, takesFocus: p.takesFocus ?? false, onClose: p.onClose, words: p.words };
  const pane = card.pane;
  const page = card.cell.page;
  if (pane.kind === "page" && page !== null) {
    return <PageDayPanel {...frame} pane={pane} state={page.state} body={p.body} destination={p.destination ?? null} />;
  }
  if (pane.kind === "planned") {
    return (
      <Panel {...frame} cell={card.cell} date={pane.date}>
        <DayTitle title={pane.title} label={pane.titleLabel} />
        {pane.next === null ? null : <p className="grow-0 text-sm" data-testid="day-next">{pane.next}</p>}
        {pane.moved === null ? null : <p className="grow-0 text-sm">{pane.moved}</p>}
        <PlannedStop cell={card.cell} words={p.words} />
        <ChosenAndRead facts={pane.facts} brief={pane.brief} words={p.words} />
      </Panel>
    );
  }
  const writing = pane.kind === "lines" ? pane.writing : undefined;
  const ended = pane.kind === "lines" ? pane.ended : undefined;
  return (
    <Panel {...frame} cell={card.cell} date={pane.date}>
      {writing === undefined ? null : <DayTitle title={writing.title} label={writing.titleLabel} />}
      {ended === undefined ? null : (
        <>
          <DayTitle title={ended.title} label={ended.titleLabel} />
          <p className="min-w-0 grow-0 text-sm wrap-anywhere" data-testid="day-ended"><Reason row={ended.line} words={p.words} /></p>
        </>
      )}
      <div className="flex flex-col gap-2 text-sm" data-testid="day-account">
        {(pane.kind === "lines" ? pane.lines : []).map((line) => (
          <p key={line} className="grow-0" data-testid="day-empty-line">
            {line}
          </p>
        ))}
      </div>
      {writing === undefined ? null : <ChosenAndRead facts={writing.facts} brief={writing.brief} words={p.words} />}
    </Panel>
  );
}

function DayTitle(p: { title: string; label: string | undefined }): React.JSX.Element {
  return (
    <>
      <h2 className="card-title min-w-0 wrap-anywhere" data-testid="day-title">
        {p.title}
      </h2>
      {p.label === undefined ? null : <span className="min-w-0 text-xs wrap-anywhere text-base-content/70" data-testid="day-title-label">{p.label}</span>}
    </>
  );
}

/** Why the page was chosen, its search, and what has been read for it: a planned day's and a writing day's alike. */
function ChosenAndRead(p: { facts: readonly PaneFact[]; brief: Brief; words: CalendarWords }): React.JSX.Element {
  return (
    <>
      <WhyWeChose brief={p.brief} words={p.words} />
      {p.facts.length === 0 ? null : (
        <Section heading={p.words["calendar.pane.search.heading"]}>
          <Facts facts={p.facts} testId="day-facts" />
        </Section>
      )}
      <WhatWeRead brief={p.brief} words={p.words} />
    </>
  );
}

/** A planned day that already has its row offers its stop, as the actions allow; one with no draft, the mail's signed stop. */
function PlannedStop(p: { cell: DayCell; words: CalendarWords }): React.JSX.Element | null {
  const [busy, startTransition] = useTransition();
  const [pressed, setPressed] = useState<DayCommand | null>(null);
  const writable = useWritable();
  const href = p.cell.page?.stopHref;
  if (!writable) return null;
  if (href !== undefined) {
    return <Link href={href} className="btn btn-ghost btn-warning min-h-11 self-start" data-testid="day-action-calendar.week.stop">{p.words["calendar.week.stop"]}</Link>;
  }
  function command(asked: DayCommand, draftId: string): void {
    setPressed(asked);
    startTransition(async () => {
      const outcome = await ask(asked, draftId);
      say(p.words[outcome.ok ? ANSWER_COPY_KEY[asked] : "calendar.answer.refused"], outcome.ok ? "ok" : "bad");
    });
  }
  return <DayActions cell={p.cell} destination={null} onCommand={command} busy={busy} pressed={busy ? pressed : null} takeDown={null} commandsOnly words={p.words} />;
}

/** The arm for a written or live page, and the one place on this screen that owns a write in flight. */
function PageDayPanel(p: {
  card: CardModel;
  pane: Extract<PaneModel, { kind: "page" }>;
  state: State;
  body: React.ReactNode;
  destination: DestinationStanding | null;
  hiddenOnPhone: boolean;
  takesFocus: boolean;
  onClose: () => void;
  words: CalendarWords;
}): React.JSX.Element {
  const { card, pane } = p;
  const page = card.cell.page!;
  const [state, expect] = useOptimistic<State>(p.state);
  const [busy, startTransition] = useTransition();
  const [pressed, setPressed] = useState<DayCommand | null>(null);

  function command(asked: DayCommand, draftId: string): void {
    setPressed(asked);
    startTransition(async () => {
      expect(COMMAND_TARGET[asked]);
      const outcome = await ask(asked, draftId);
      say(p.words[outcome.ok ? ANSWER_COPY_KEY[asked] : "calendar.answer.refused"], outcome.ok ? "ok" : "bad");
    });
  }

  // During a write the page shows the state the write asks for; a stopped page offers nothing.
  const stage = state === page.state ? page.stage : STAGE_OF[state];
  const shown: DayCell =
    stage === null
      ? { ...card.cell, page: null, empty: { cause: "page_cannot_go_live", state: "skipped" }, ended: { kind: "stopped", on: card.day } }
      : { ...card.cell, page: { ...page, state, stage } };
  const takeDown = page.stage === "live" && page.liveUrl !== null && page.draftId !== null ? page.draftId : null;

  return (
    <Panel card={card} cell={shown} date={pane.date} host={pane.host} hiddenOnPhone={p.hiddenOnPhone} takesFocus={p.takesFocus} onClose={p.onClose} words={p.words}>
      <h2 className="card-title min-w-0 wrap-anywhere" data-testid="day-title">
        {pane.title}
      </h2>
      {pane.titleLabel === undefined ? null : <span className="min-w-0 text-xs wrap-anywhere text-base-content/70" data-testid="day-title-label">{pane.titleLabel}</span>}
      {pane.becameUpdate === null ? null : <p className="grow-0 text-sm" data-testid="day-became-update-line">{pane.becameUpdate}</p>}
      {pane.notes.map((note) => (
        <p key={note} className="grow-0 text-sm" data-testid="day-needs-you-line">
          {note}
        </p>
      ))}
      {pane.next === null ? null : <p className="grow-0 text-sm" data-testid="day-next">{pane.next}</p>}
      <DayActions cell={shown} destination={p.destination} onCommand={command} busy={busy} pressed={busy ? pressed : null} takeDown={stage === null ? null : takeDown} words={p.words} />
      {pane.why === null ? null : <p className="grow-0 text-sm">{pane.why}</p>}
      {pane.adds === null ? null : <p className="grow-0 text-sm" data-testid="day-adds">{pane.adds}</p>}
      {pane.unread !== null ? (
        <p className="grow-0 text-sm" data-testid="day-body-unread">
          {pane.unread}
        </p>
      ) : p.body === undefined ? null : pane.sources !== null ? (
        <SourcedBody sources={pane.sources} draftId={pane.draftId} words={p.words} label={fill(p.words["calendar.pane.body.label"], { title: pane.title })}>
          {p.body}
        </SourcedBody>
      ) : (
        <div
          className="prose min-w-0 max-w-none border-t border-base-300 pt-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
          tabIndex={0}
          aria-label={fill(p.words["calendar.pane.body.label"], { title: pane.title })}
          data-testid="day-body"
        >
          {p.body}
        </div>
      )}
    </Panel>
  );
}

/** A titled block of the pane: an `h3` under its `h2`, its lines kept together. */
function Section(p: { heading: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="text-sm font-semibold">{p.heading}</h3>
      {p.children}
    </section>
  );
}

function Facts(p: { facts: readonly { label: string; value: string; mono?: boolean }[]; testId?: string }): React.JSX.Element {
  return (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm" data-testid={p.testId}>
      {p.facts.map((fact) => (
        <div key={fact.label} className="contents">
          <dt className="text-base-content/70">{fact.label}</dt>
          <dd className={`min-w-0 wrap-anywhere ${fact.mono === true ? "num" : ""}`}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One sentence, with the page it names linked. */
function Reason({ row, words }: { row: ReasonRow; words: CalendarWords }): React.JSX.Element {
  return (
    <>
      {row.text}
      {row.link === null ? null : (
        <>
          {/* eslint-disable-next-line local/no-plain-app-link -- the customer's own page, not a screen of the app */}
          <a href={row.link.href} target="_blank" rel="noopener noreferrer" className="link">
            {row.link.words}
            <span className="sr-only"> {words["draft.live.new-tab"]}</span>
          </a>
          {row.link.after}
        </>
      )}
    </>
  );
}

/** Each stored reason as one sentence, then the parts that lowered its rank as a quiet note. */
function WhyWeChose(p: { brief: Brief; words: CalendarWords }): React.JSX.Element | null {
  const { reasons, notes } = p.brief;
  if (reasons.length === 0 && notes.length === 0) return null;
  return (
    <Section heading={p.words["calendar.pane.why.heading"]}>
      <ul className="list min-w-0" data-testid="day-why">
        {reasons.map((reason) => (
          <li key={reason.text + (reason.link?.words ?? "")} className="list-row min-w-0 px-0 py-1.5 text-sm">
            <span className="min-w-0 wrap-anywhere">
              <Reason row={reason} words={p.words} />
            </span>
          </li>
        ))}
      </ul>
      {notes.map((note) => (
        <p key={note} className="grow-0 text-xs text-base-content/70">
          {note}
        </p>
      ))}
    </Section>
  );
}

/** What has been read for the search, only where the week stored its research: the counts, then each page's host. */
function WhatWeRead(p: { brief: Brief; words: CalendarWords }): React.JSX.Element | null {
  const research = p.brief.research;
  if (research === null) return null;
  return (
    <Section heading={p.words["calendar.pane.research.heading"]}>
      {research.line === null ? null : <p className="grow-0 text-sm">{research.line}</p>}
      {research.counts.length === 0 ? null : <Facts facts={research.counts} />}
      {research.pages.length === 0 ? null : (
        <ul className="list min-w-0" aria-label={research.label} data-testid="day-read">
          {research.pages.map((page) => (
            <li key={page.url} className="list-row min-w-0 px-0 py-0 text-sm">
              <a href={page.url} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-6 min-w-0 items-center wrap-anywhere">
                {page.host}
                <span className="sr-only"> {p.words["draft.live.new-tab"]}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="grow-0 text-xs text-base-content/70">{research.later}</p>
    </Section>
  );
}
