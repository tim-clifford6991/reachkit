// SPEC §7 — a page's own screen, at `/app/draft/{id}`: one read, one client component that owns its interactions.
//
// The generated-content label is resolved here: `renderGenerated` returns the label and the text as one value, so the two
// cannot be drawn apart. The shell's layout owns this route's screen root.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { formatCount } from "@/lib/presentation/format";
import { fromStored, renderGenerated } from "@/lib/presentation/generated";
import { DESTINATION_HREF } from "../../_shell/destinations";
import { AiReads } from "./AiReads";
import { GoogleLine } from "./GoogleLine";
import { DraftScreen } from "./DraftScreen";
import { FramedArticle } from "./FramedArticle";
import { draftWords } from "./words";
import { whyLineOf } from "@/lib/opportunities/why";
import { PageFacts } from "./PageFacts";
import { PageRecordBlock } from "./PageRecordBlock";
import { readDraft, readDraftTitle } from "./provider";
import { readWeekBodies } from "../../calendar/provider";
import { sourcesOf } from "../../calendar/week-screen";
import { pageCitations } from "@/lib/generate/citations";
import { spare } from "../../_session/demo";

/**
 * /app/draft/{draftId}'s own `<title>`.
 *
 * This screen's name is **the page's own title**, so a reader holding twenty tabs sees which page
 * is waiting for them.
 *
 * It reads the owned row only, the one request-cached read the render below
 * shares, so a prefetch never builds the draft and the two cannot disagree.
 *
 * The static key stays as the floor — a draft that has no title yet, a
 * draft id that resolves to nothing, and a page this account does not own
 * all read "Your page — ReachKit", which says what the screen is without
 * saying whether an id exists.
 */
export async function generateMetadata(p: {
  params: DraftParams | Promise<DraftParams>;
}): Promise<Metadata> {
  const { draftId } = await p.params;
  const title = (await readDraftTitle(draftId))?.trim() ?? "";
  return {
    title: title === "" ? copy("meta.app.draft.title") : copy("meta.app.draft.title.page", { title }),
  };
}

interface DraftParams {
  draftId: string;
}

export default async function DraftPage(p: {
  params: DraftParams | Promise<DraftParams>;
}): Promise<React.JSX.Element> {
  const { draftId } = await p.params;
  // The bodies read filters by the session's own site, so starting it beside the draft shows a stranger's id nothing.
  const [view, bodies] = await Promise.all([readDraft(draftId), readWeekBodies([draftId]).catch(spare(null))]);

  if (view === null) {
    // One line for a page that is not theirs and an id that does not exist, and a way back.
    return (
      <div className="flex flex-col items-start gap-4" data-testid="draft-not-found">
        <p>{copy("draft.not-found")}</p>
        <Link href={DESTINATION_HREF.calendar} className="btn btn-sm btn-primary" data-testid="draft-not-found-back">
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          {copy("draft.back")}
        </Link>
      </div>
    );
  }

  // The page as ReachKit wrote it. `body` is `bodyMdGenerated` — the text at generation, not the
  // text as it now stands — so the label speaks for what ReachKit produced and never for what the
  // customer has since typed.
  const generated = renderGenerated(fromStored(view.bodyMdGenerated), { written: true });

  // Only the live arm draws the facts and the page's AI reads, so only it starts their reads.
  const live = view.takeDown !== null && view.live !== null;
  const facts = live ? <PageFacts /> : undefined;
  const reads = live ? <AiReads /> : undefined;
  const google = live ? <GoogleLine draftId={view.draftId} reading={view.live?.reading ?? null} timeZone={view.timeZone} /> : undefined;
  // The Sources tab reads the page as This Week's pane does; an unread body leaves the tab out.
  const row = bodies?.get(draftId);
  const sources = row === undefined ? null : sourcesOf(pageCitations(row), { live, goesLive: !live && view.doNothing.publishesAt !== null }, view.timeZone);

  const record = view.record === null ? undefined : <PageRecordBlock record={view.record} timeZone={view.timeZone} />;
  const planWhy = view.target.kind === "target" ? whyLineOf(view.target.why?.planReason) : null;
  const volume = view.target.kind === "target" ? view.target.target.volume : null;
  const volumeLine = volume === null || volume.kind === "unmeasured" ? null : formatCount(volume.value);
  return <DraftScreen view={view} generatedLabel={generated.label} article={<FramedArticle view={view} />} facts={facts} reads={reads} google={google} record={record} sources={sources} planWhy={planWhy} volumeLine={volumeLine} words={draftWords()} />;
}
