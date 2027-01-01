// SPEC §7 *This week and a page's screen* — its one client component: the head, the rail with Edit and Stop, and the page's notes
// as tabs above the article (plates F4b/F8), Markdown edit with live preview in the Page tab, and a back link to This Week.
//
// It holds what the parts share: which arm is on display, the buffer (`useDraftText`) and the state a press asked for.
"use client";

import type React from "react";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { ArrowLeft } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { say } from "../../../../_toast/say";
import { formatDate } from "../../_shell/format";
import { useWritable } from "../../_shell/writable";
import { COMMAND_TARGET, publishing } from "../../calendar/publishing";
import type { SourcesModel } from "../../calendar/week-screen";
import type { DraftCommand } from "./actions";
import { DayTimeline, DecidePanel, daySteps } from "./DecidePanel";
import { DraftEditor } from "./DraftEditor";
import { DraftHead } from "./DraftHead";
import { DraftTabs } from "./DraftTabs";
import type { EditorPane, PreviewFrame } from "./Editor";
import { factPresentIn } from "./grounded";
import { goneFact, HeldAlert } from "./HeldAlert";
import { LiveAddress, LiveRail } from "./LivePage";
import type { DraftView } from "./model";
import { PublishedPageView } from "./PublishedPageView";
import { SHAPE } from "./shape";
import { sameText, useDraftText } from "./useDraftText";
import type { DraftWords } from "./words";

/** The writes this screen can ask for. All are §9 edges and go to the
 *  state machine through the seam. */
function ask(
  command: DraftCommand,
  draftId: string,
): ReturnType<typeof publishing.veto> {
  return publishing[command]({ draftId });
}

export function DraftScreen(p: {
  view: DraftView;
  /** The label, resolved on the server by `renderGenerated`, the one sink for model text, as a plain string. */
  generatedLabel: string;
  article: React.ReactNode; // The page as its readers get it, drawn on the server from the stored text.
  facts?: React.ReactNode; // Facts we can quote: a server boundary the live arm draws.
  reads?: React.ReactNode; // A hosted page's AI reads, in How It's Doing.
  google?: React.ReactNode; // The live page's one line on Google.
  record?: React.ReactNode; // The page's own record, drawn on the server.
  /** The page's sources in This Week's own model; `null` where its body could not be read. */
  sources: SourcesModel | null;
  planWhy: string | null; volumeLine: string | null; // The week's stored reason and the target's searches, written on the server.
  words: DraftWords;
}): React.JSX.Element {
  const { view } = p;
  const [editing, setEditing] = useState(false);
  const [, setTab] = useQueryState("tab", parseAsString.withOptions({ history: "replace", scroll: false }));
  const writable = useWritable();
  /** The editor lives in the Page tab, so Edit opens it from whichever tab is showing. */
  const openEditor = (): void => {
    if (!writable) return;
    draft.open();
    setEditing(true);
    void setTab(null);
  };
  const [pane, setPane] = useState<EditorPane>("markdown");
  /** Held here, as the pane is, so both outlast a closed editor. */
  const [frame, setFrame] = useState<PreviewFrame>("desktop");
  const draft = useDraftText(view, p.words);
  const { bodyMd } = draft.text;
  // The frame draws the stored text, so words a save refused are shown where they are: in the editor.
  if (!editing && draft.refused !== null) setEditing(true);
  /** The state a press asks for, until the server answers: the stage chip and the rail's controls both read it. */
  const [state, expect] = useOptimistic(view.state);
  const [deciding, startDeciding] = useTransition();
  /** Which command the pending press is, so only its button spins. */
  const [pressed, setPressed] = useState<DraftCommand | null>(null);

  /** One press: show the state the command asks for, ask for it, and say
   *  what came back. Neither arm is silent. */
  function decide(command: DraftCommand): void {
    setPressed(command);
    startDeciding(async () => {
      expect(COMMAND_TARGET[command]);
      const outcome = await ask(command, view.draftId);
      say(
        outcome.ok ? p.words[command === "putLive" ? "draft.answer.put-live" : "draft.answer.veto"] : p.words["draft.answer.refused"],
        outcome.ok ? "ok" : "bad",
      );
    });
  }

  // The highlight is a function of the buffer, never of a stored flag.
  const grounded = factPresentIn(bodyMd, view.grounded.passage);
  const editedNote = view.authorship.edited ? fill(p.words["draft.authorship.edited"], { at: formatDate(view.authorship.firstEditedAt, view.timeZone) }) : null;
  // A page that went live, and one its customer stopped.
  const live = view.takeDown !== null && view.live !== null ? view.live : null;
  const stopped = view.takeDown?.kind === "stopped";
  const publishesAt = view.doNothing.publishesAt;
  const timeline = live === null && publishesAt !== null && state === view.state ? (
    <div className="lg:hidden">
      <DayTimeline steps={daySteps(view, publishesAt)} words={p.words} />
    </div>
  ) : null;

  const page = editing ? (
    <DraftEditor
      view={view}
      draft={draft}
      grounded={grounded}
      pane={pane}
      onPane={setPane}
      frame={frame}
      onFrame={setFrame}
      onLeave={() => {
        setEditing(false);
        draft.finish();
      }}
      words={p.words}
    />
  ) : (
    <>
      {draft.rulesFailed ? <HeldAlert gone={goneFact(draft.recordedChecks, view.grounded)} words={p.words} /> : null}
      {live === null || stopped ? null : <LiveAddress url={live.url} words={p.words} />}
      <PublishedPageView
        url={view.publisher.url}
        // A live or stopped page is no preview.
        {...(view.takeDown === null ? { caption: p.words["draft.preview.caption"] } : {})}
      >
        {p.article}
      </PublishedPageView>
      {/* Where the customer has edited, the note that keeps the generated-content label from speaking for their words. */}
      {editedNote === null ? null : (
        <p className="text-xs text-base-content/70" data-testid="draft-edited-note">
          {editedNote}
        </p>
      )}
      {draft.unsaved ? (
        <p className="text-xs text-base-content/70" data-testid="draft-unsaved">
          {p.words["draft.edit.saving"]}
        </p>
      ) : null}
      {p.record}
      {timeline}
    </>
  );

  // The editor was left and its words are stored: the article and what is read from the text are drawn again from them.
  const redraw = !editing && live === null && !draft.unsaved && !sameText({ ...draft.text, title: draft.title }, view);

  return (
    <div className={SHAPE.screen} data-testid="draft-view">
      <Link href="/app/calendar" className={SHAPE.back} data-testid="draft-back">
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
        {p.words["draft.back"]}
      </Link>

      <div className={SHAPE.grid}>
        <DraftHead
          view={view}
          state={state}
          stopped={stopped}
          bodyMd={bodyMd}
          claim={draft.claim}
          planWhy={p.planWhy}
          generatedLabel={p.generatedLabel}
          words={p.words}
        />

        {live === null ? (
          <DecidePanel
            view={view}
            state={state}
            deciding={deciding}
            pressed={deciding ? pressed : null}
            bodyMd={bodyMd}
            onEdit={openEditor}
            onCommand={decide}
            words={p.words}
          />
        ) : (
          <LiveRail view={view} live={live} onEdit={openEditor} words={p.words} />
        )}

        <section className={SHAPE.tabs} aria-label={p.words["draft.tabs.label"]} data-testid="draft-page">
          <DraftTabs
            view={view}
            draft={draft}
            grounded={grounded}
            live={live}
            stopped={stopped}
            page={page}
            facts={p.facts}
            reads={p.reads}
            google={p.google}
            sources={p.sources}
            volumeLine={p.volumeLine}
            words={p.words}
          />
        </section>
      </div>
      {draft.openVersion === null ? null : <OpenVersion draftId={draft.openVersion} />}
      {redraw ? <Redraw /> : null}
    </div>
  );
}

/** Reads the screen again, once per mount. */
function Redraw(): null {
  const router = useRouter();
  useEffect(() => router.refresh(), [router]);
  return null;
}

/** Moves to the version a live page's edit wrote. */
function OpenVersion(p: { draftId: string }): null {
  const router = useRouter();
  useEffect(() => {
    router.push(`/app/draft/${p.draftId}`);
  }, [router, p.draftId]);
  return null;
}
