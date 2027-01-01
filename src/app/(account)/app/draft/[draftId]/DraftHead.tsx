// SPEC §7 *This week and a page's screen* — the head: the title, the stage as This Week names it, new page or update, and why it was written.
"use client";

import type React from "react";
import { CircleCheck, Plus, RefreshCw, Search } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { formatCount } from "@/lib/presentation/format";
import { STAGE_OF, TONE_BADGE, type State } from "../../calendar/stages";
import { wordCount, type ClaimState, type DraftView } from "./model";
import { SHAPE } from "./shape";
import { stageChipOf } from "./stage";
import type { DraftWords } from "./words";

/** Between the meta line's two halves: the written line and the label. */
const META_SEPARATOR = " · ";

export function DraftHead(p: {
  view: DraftView;
  /** The state the screen believes, which a press moves before the server answers. */
  state: State;
  stopped: boolean;
  bodyMd: string;
  claim: ClaimState;
  planWhy: string | null;
  generatedLabel: string;
  words: DraftWords;
}): React.JSX.Element {
  const { view, state, stopped, claim } = p;
  const matchedLine = claim.state === "failed" ? fill(p.words["draft.claim.matched"], { entry: claim.matchedEntry }) : null;

  /** The stage as This week names the page read; a press in flight projects its asked-for state through the calendar's
   *  table, as the day panel does. `null` draws no chip, which is what a stopped page reads as the moment Stop is pressed. */
  const stage = state === view.state ? view.stage : STAGE_OF[state];
  const chip = stage === null ? null : stageChipOf(stage);
  /** A new page or an update of one the site has; nothing where unread. */
  const update = view.target.kind !== "unknown" && (view.target.kind === "fix" || view.target.update === true);
  const KindIcon = update ? RefreshCw : Plus;
  const kind = view.target.kind === "unknown" ? null : p.words[update ? "calendar.card.update" : "calendar.card.new-page"];

  const stageBadge =
    chip === null ? null : (
      <span
        // Ready is the board's primary pill here: nothing is asked of the reader, so it is no warning.
        className={`badge badge-soft ${stage === "your_review" ? "badge-primary" : TONE_BADGE[chip.tone]}`}
        data-testid={`draft-stage-${stage}`}
      >
        {/* Ready draws the board's tick; every other stage keeps its dot. */}
        {stage === "your_review" ? (
          <CircleCheck className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
        ) : (
          <span
            className={`size-1.5 shrink-0 rounded-full bg-current ${chip.beacon}`}
            aria-hidden
          />
        )}
        {p.words[chip.word]}
      </span>
    );

  const n = wordCount(p.bodyMd);
  // Near enough to read at a glance: the nearest hundred from 200, else the nearest ten.
  const words = fill(p.words["draft.words"], { words: formatCount(n >= 200 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10) });
  const why = view.target.kind === "target" ? p.planWhy : view.target.kind === "fix" ? p.words["draft.target.fix"] : null;

  return (
    <header className={SHAPE.head} data-testid="draft-head">
      <h1 className="line-clamp-2 min-w-0 wrap-anywhere" title={view.shownTitle} data-testid="draft-title">
        {view.shownTitle}
      </h1>
      <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-base-content/70" data-testid="draft-claim">
        {stopped ? (
          <span className="badge badge-soft badge-warning" data-testid="live-stopped">
            {p.words["draft.stopped.badge"]}
          </span>
        ) : (
          stageBadge
        )}
        {kind === null ? null : (
          <span className="badge badge-ghost gap-1" data-testid="draft-kind">
            <KindIcon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            {kind}
          </span>
        )}
        <span data-testid="draft-written">{words}</span>
        {/* The generated-content label, bound to the text it speaks for. */}
        <span aria-hidden>{META_SEPARATOR}</span>
        <span data-testid="draft-generated-label">{p.generatedLabel}</span>
      </p>
      {why === null ? null : (
        <p className="flex min-w-0 items-start gap-2 text-sm" data-testid="draft-why">
          <Search size={16} strokeWidth={1.75} className="text-primary mt-0.5 shrink-0" aria-hidden />
          <span className="min-w-0 wrap-anywhere">
            <strong>{p.words["draft.why.title"]}</strong>
            {META_SEPARATOR}
            {why}
          </span>
        </p>
      )}
      {matchedLine === null ? null : <p className="text-sm">{matchedLine}</p>}
    </header>
  );
}
