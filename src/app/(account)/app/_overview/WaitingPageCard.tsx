// SPEC §4 (owner E4, 2026-10-19; board Main) — today's page, first on
// `/app` while one is in review: when it goes live, its title, *Read or edit*
// and *Stop this page*, and what Stop does.
import type React from "react";
import Link from "next/link";
import { Clock4, Eye } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { HELD_COPY_KEY } from "@/lib/presentation/stopped";
import { formatDateTime, formatShortDay, formatTime } from "../_shell/format";
import { writtenLine } from "../_shell/written";
import { addDays, dayKeyOf } from "../calendar/dates";
import { KindChip } from "../calendar/DayCard";
import { StopThisPage } from "./StopThisPage";
import { inDemo } from "../_session/demo";
import { stopWords } from "./words";
import type { WaitingPage } from "./waiting";

const TEST_ID = "overview-waiting";
const READ_ACTION = "overview.alert.pending-veto.action" satisfies CopyKey;

function When(p: { goesLiveAt: Date; timeZone: string; now: Date }): React.JSX.Element {
  const time = formatTime(p.goesLiveAt, p.timeZone);
  const day = dayKeyOf(p.goesLiveAt, p.timeZone);
  const today = dayKeyOf(p.now, p.timeZone);
  const line =
    day === today
      ? writtenLine("overview.today.eyebrow", { time })
      : day === addDays(today, 1)
        ? writtenLine("overview.today.eyebrow.tomorrow", { time })
        : writtenLine("overview.today.eyebrow.on", { day: formatShortDay(p.goesLiveAt, p.timeZone), time });
  return (
    <time dateTime={p.goesLiveAt.toISOString()} title={formatDateTime(p.goesLiveAt, p.timeZone)}>
      {line}
    </time>
  );
}

export function WaitingPageCard(p: {
  page: WaitingPage;
  timeZone: string;
  now: Date;
}): React.JSX.Element {
  const { page } = p;
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid={TEST_ID}>
      <div className="card-body min-w-0 flex-row flex-wrap items-center gap-x-5 gap-y-3.5 p-4 sm:p-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-field bg-primary/10 text-primary" aria-hidden>
          <Clock4 className="size-5" strokeWidth={1.75} />
        </span>
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-0.5">
          {/* The screen's own notices already say a pause and our own stop; *do nothing* answers a control the demo has not. */}
          {page.held === "publishing_paused" || page.held === "reachkit_stopped" || (inDemo() && page.held === null && page.goesLiveAt === null) ? null : page.held !== null || page.goesLiveAt === null ? (
            <p className="text-sm text-base-content/70" data-testid="overview-waiting-held">
              {copy(page.held === null ? "publish.veto.ask.do-nothing" : HELD_COPY_KEY[page.held])}
            </p>
          ) : (
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-primary" data-testid="overview-waiting-when">
              <When goesLiveAt={page.goesLiveAt} timeZone={p.timeZone} now={p.now} />
            </p>
          )}
          {page.update ? <div className="flex"><KindChip update label={copy("calendar.card.update")} /></div> : null}
          <p className="line-clamp-2 min-w-0 font-bold" title={page.title} data-testid="overview-waiting-title">
            {page.title}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-start gap-2.5">
          <Link className="btn btn-soft btn-primary min-h-11" href={page.href} data-testid="overview-waiting-read">
            <Eye size={20} strokeWidth={1.75} aria-hidden />
            {copy(inDemo() ? "calendar.action.read-full-page" : READ_ACTION)}
          </Link>
          <StopThisPage draftId={page.draftId} words={stopWords()} />
        </div>
        {inDemo() ? null : (
          <p className="basis-full text-xs text-base-content/70" data-testid="overview-stop-note">
            {copy(page.update ? "overview.today.stop-note.update" : "overview.today.stop-note")}
          </p>
        )}
      </div>
    </section>
  );
}
