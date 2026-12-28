// SPEC §7 *This week and a page's screen* — *Edit This Page*: the page's fields and questions, the live rule banner and the save line. It draws the
// buffer (`useDraftText`) and holds no state, so leaving it loses nothing.
"use client";

import type React from "react";
import { Fragment, useMemo } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, Check, LoaderCircle } from "lucide-react";
import { askedAt, type FaqEntry } from "@/lib/publish/render/faq";
import { parseMarkdown } from "@/lib/publish/render/markdown";
import { fill } from "@/lib/presentation/copy/fill";
import { formatCount, formatTime } from "../../_shell/format";
import { PageSkeleton } from "../../_shell/skeletons";
import { TONE_BADGE } from "../../calendar/stages";
import { CLAIM_COPY_KEY, CLAIM_TONE } from "./claim";
import type { EditorPane, PreviewFrame } from "./Editor";
import { WARNING_RULES } from "@/lib/generate/rules/types";
import { goneFact, HeldAlert } from "./HeldAlert";
import { liveBreaks, type MarkInputs } from "./marks";
import type { DraftView } from "./model";
import { REFUSED_COPY_KEY } from "./save";
import type { DraftBuffer } from "./useDraftText";
import type { DraftWords } from "./words";
// CodeMirror loads only when the edit arm opens; the read view never fetches it.
const Editor = dynamic(() => import("./Editor").then((m) => m.Editor), { loading: PageSkeleton });

const TITLE_FIELD_ID = "draft-edit-title";
const DESCRIPTION_FIELD_ID = "draft-edit-description";
const TITLE_NOTE_ID = "draft-edit-title-note";
const QUESTIONS_ID = "draft-edit-questions";

/** `fieldset-legend` for its row layout, at the page's own label weight. */
const KEY_LABEL = "fieldset-legend text-sm font-normal text-base-content/70";

export function DraftEditor(p: {
  view: DraftView;
  draft: DraftBuffer;
  /** Whether the recorded fact still stands in the buffer. */
  grounded: boolean;
  pane: EditorPane;
  onPane: (pane: EditorPane) => void;
  frame: PreviewFrame;
  onFrame: (frame: PreviewFrame) => void;
  onLeave: () => void;
  words: DraftWords;
}): React.JSX.Element {
  const { view, draft } = p;
  const { text, unsaved, refused, savedAt, claim, edit, flush } = draft;
  const { bodyMd } = text;

  /** The title is read too: a page renamed after its business is a break the moment it is typed. */
  const markInputs = useMemo<MarkInputs>(
    () => ({
      title: draft.title,
      // The domain's own tokens, never a measured brand (`marks.ts`).
      businessName: null,
      domain: view.domain,
      doNotClaim: view.ruleFacts.doNotClaim,
      rivals: view.ruleFacts.rivals,
      pageType: view.ruleFacts.pageType,
      brief: {
        facts: view.writtenFrom.facts.map((fact) => fact.passage),
        queries: view.ruleFacts.queries,
        ...(view.writtenFrom.answerCounts === undefined ? {} : { answerCounts: view.writtenFrom.answerCounts }),
        ...(view.writtenFrom.marketFacts === undefined ? {} : { marketFacts: view.writtenFrom.marketFacts }),
      },
    }),
    [draft.title, view.domain, view.ruleFacts, view.writtenFrom]
  );

  /** The banner's alone: whether the page publishes is the saved battery's answer. */
  const breaks = useMemo(() => liveBreaks(bodyMd, markInputs), [bodyMd, markInputs]);

  /** A live break or a recorded one holds the page alike; a warning holds nothing, and unchecked text says neither. */
  const rulesLive =
    breaks.some((each) => !WARNING_RULES.has(each.rule)) || draft.rulesFailed ? (
      <HeldAlert gone={goneFact(draft.recordedChecks, view.grounded, p.grounded)} words={p.words} />
    ) : !draft.passed ? null : (
      // Nothing broken is a zero state, so it is quiet (`docs/DESIGN.md`).
      <p
        className="rounded-box bg-base-200 flex items-start gap-2 px-4 py-3 text-sm"
        data-testid="draft-rules-ok"
      >
        <Check size={16} strokeWidth={1.75} className="text-success mt-0.5 shrink-0" aria-hidden />
        <span className="min-w-0">{p.words["draft.editor.rules-ok"]}</span>
      </p>
    );

  /** A question the body asks as its own heading is answered there, so it has no field; judged on the saved text, so none
   *  leaves while it is typed in. */
  const fields = useMemo(() => {
    const blocks = parseMarkdown(view.bodyMd);
    return view.faq.flatMap((entry, i) => (askedAt(blocks, entry.question) >= 0 ? [] : [i]));
  }, [view.bodyMd, view.faq]);
  /** A question and its answer are one paragraph each, so a line break is a space. */
  const editFaq = (at: number, change: Partial<FaqEntry>): void =>
    edit({ faq: text.faq.map((entry, i) => (i === at ? { ...entry, ...change } : entry)) });
  const oneLine = (typed: string): string => typed.replace(/\s*\n\s*/g, " ");

  /** Every state has its word: an empty do-not-claim list is never a silent pass. */
  const claimBadge = (
    <span
      className={`badge badge-soft ${TONE_BADGE[CLAIM_TONE[claim.state]]}`}
      data-testid={`draft-claim-${claim.state}`}
    >
      {/* Held still: the calm layer's one loop is the review dot. */}
      {claim.state === "outstanding" ? (
        <LoaderCircle size={12} strokeWidth={2.5} aria-hidden />
      ) : null}
      {p.words[CLAIM_COPY_KEY[claim.state]]}
    </span>
  );

  /** Off the buffer; the domain alone, since a page in review has no path yet. */
  const searchResult = (
    <section className="card card-border bg-base-100 min-w-0" data-testid="draft-search-result">
      <div className="card-body min-w-0 gap-1">
        <h2 className="eyebrow">{p.words["draft.editor.tab.search"]}</h2>
        {/* A domain is a value: the box scrolls, it is never cut (`src/ui/type.css`). */}
        <span className="num min-w-0 max-w-full overflow-x-auto text-xs opacity-70" tabIndex={0}>
          {view.domain}
        </span>
        <p className="text-primary min-w-0 text-lg wrap-anywhere" data-testid="draft-search-title">
          {draft.title}
        </p>
        <p className="min-w-0 text-sm opacity-70 wrap-anywhere" data-testid="draft-search-description">
          {text.description}
        </p>
      </div>
    </section>
  );

  const stateBadge = refused !== null ? (
    <span className="badge badge-error" data-testid="draft-edit-state-unsaved">
      {p.words["draft.edit.state.unsaved"]}
    </span>
  ) : unsaved ? (
    <span className="badge badge-ghost" data-testid="draft-edit-state-edited">
      {p.words["draft.edit.state.edited"]}
    </span>
  ) : (
    claimBadge
  );
  const saveLine = refused !== null
    ? p.words[REFUSED_COPY_KEY[refused]]
    : unsaved
      ? p.words["draft.edit.saving"]
      : savedAt === null
        ? null
        : fill(p.words["draft.edit.saved"], {
            at: formatTime(savedAt, view.timeZone),
          });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="btn btn-sm btn-ghost" onClick={p.onLeave} data-testid="draft-edit-back">
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          {p.words["draft.edit.back"]}
        </button>
        {stateBadge}
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold break-words">{draft.title}</h2>
        {saveLine === null ? null : (
          <span
            className="text-xs text-base-content/70"
            data-testid="draft-save-line"
          >
            {saveLine}
          </span>
        )}
      </div>
      {rulesLive}
      {/* `label`, not `legend`: a legend names the group, so axe finds the field without a name. */}
      <fieldset className="fieldset gap-2">
        <label className={KEY_LABEL} htmlFor={TITLE_FIELD_ID}>
          {p.words["draft.edit.title-label"]}
        </label>
        <input
          id={TITLE_FIELD_ID}
          type="text"
          className="input w-full"
          value={text.title}
          onChange={(e) => edit({ title: e.target.value })}
          onBlur={flush}
          aria-describedby={draft.titleKept ? TITLE_NOTE_ID : undefined}
          data-testid="draft-editor-title"
        />
        {/* Always mounted: a screen reader speaks a live region only when its words change. */}
        <p id={TITLE_NOTE_ID} role="status" className="text-xs text-base-content/70 empty:hidden" data-testid="draft-title-kept">
          {draft.titleKept ? p.words["draft.edit.title-kept"] : null}
        </p>
        <label className={KEY_LABEL} htmlFor={DESCRIPTION_FIELD_ID}>
          {p.words["draft.edit.description-label"]}
          {/* A count and not a verdict: no rule bounds a description's length. */}
          <span className="num ms-auto text-xs text-base-content/70" data-testid="draft-description-count">
            {fill(p.words["draft.editor.description-count"], {
              n: formatCount(text.description.length),
            })}
          </span>
        </label>
        <textarea
          id={DESCRIPTION_FIELD_ID}
          className="textarea h-20 w-full"
          value={text.description}
          onChange={(e) => edit({ description: e.target.value })}
          onBlur={flush}
          data-testid="draft-editor-description"
        />
      </fieldset>
      <div className="divider my-0" />
      <Editor
        bodyMd={bodyMd}
        faq={text.faq}
        onChange={(next) => edit({ bodyMd: next })}
        onFlush={flush}
        markFact={p.grounded ? view.grounded.passage : null}
        pane={p.pane}
        onPane={p.onPane}
        frame={p.frame}
        onFrame={p.onFrame}
        inputs={markInputs}
        address={view.publisher.url}
        words={p.words}
        searchResult={searchResult}
      />
      {fields.length === 0 ? null : (
        <section className="flex min-w-0 flex-col gap-2" aria-labelledby={QUESTIONS_ID} data-testid="draft-editor-questions">
          <h3 id={QUESTIONS_ID} className="text-lg font-semibold">
            {p.words["body.faq.heading"]}
          </h3>
          <p className="text-sm text-base-content/70">{p.words["draft.edit.faq-note"]}</p>
          {fields.map((at, i) => (
            <fieldset key={at} className="fieldset gap-2">
              {(["question", "answer"] as const).map((half) => (
                <Fragment key={half}>
                  <label className={KEY_LABEL} htmlFor={`draft-edit-${half}-${at}`}>
                    {fill(p.words[`draft.edit.faq-${half}`], { n: formatCount(i + 1) })}
                  </label>
                  <textarea
                    id={`draft-edit-${half}-${at}`}
                    className="textarea field-sizing-content min-h-11 w-full"
                    rows={half === "question" ? 1 : 3}
                    value={text.faq[at]?.[half] ?? ""}
                    onChange={(e) => editFaq(at, { [half]: oneLine(e.target.value) })}
                    onBlur={flush}
                    data-testid={`draft-editor-${half}-${i + 1}`}
                  />
                </Fragment>
              ))}
            </fieldset>
          ))}
        </section>
      )}
      <p className="text-sm text-base-content/70" data-testid="draft-edit-footnote">
        {p.words["draft.edit.footnote"]}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          data-testid="draft-edit-done"
          onClick={p.onLeave}
        >
          {p.words["draft.edit.done"]}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          data-testid="draft-edit-discard"
          onClick={draft.discard}
        >
          {p.words["draft.edit.discard"]}
        </button>
      </div>
    </>
  );
}
