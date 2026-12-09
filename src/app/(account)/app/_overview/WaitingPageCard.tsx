// SPEC §4 (owner E4, 2026-10-19; board Main) — today's page, first on
// `/app` while one is in review: when it goes live, its title, *Read or edit*
// and *Stop this page*, and what Stop does.
import type React from "react";
import Link from "next/link";
import { Clock4, Eye } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { formatDateTime, formatShortDay, formatTime } from "../_shell/format";
import { writtenLine } from "../_shell/written";
import { addDays, dayKeyOf } from "../calendar/dates";
import { KindChip } from "../calendar/DayCard";
import { dayWords } from "../calendar/words";
import { StopThisPage } from "./StopThisPage";
import { stopWords } from "./words";
import type { WaitingPage } from "./waiting";

const TEST_ID = "overview-waiting";
const READ_ACTION = "overview.alert.pending-veto.action" satisfies CopyKey;

function When(p: { goesLiveAt: Date | null; timeZone: string; now: Date }): React.JSX.Element | null {
  if (p.goesLiveAt === null) return <>{writtenLine("overview.waiting.waits")}</>;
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
  /** Whether a publish is scheduled at all — the shell's own answer. */
  scheduled: boolean;
  /** The site is not paid for: the line names why in place of a time. */
  unpaid: "unpaid" | "ended" | null;
  timeZone: string;
  now: Date;
}): React.JSX.Element {
  const { page } = p;
  // Publishing is off, or ReachKit stopped: the head says so, and a time
  // beside it would say the page is on its way.
  const held = page.goesLiveAt !== null && !p.scheduled;

  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid={TEST_ID}>
      <div className="card-body min-w-0 flex-row flex-wrap items-center gap-x-5 gap-y-3.5 p-4 sm:p-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-field bg-primary/10 text-primary" aria-hidden>
          <Clock4 className="size-5" strokeWidth={1.75} />
        </span>
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-0.5">
          {p.unpaid !== null ? (
            <p className="text-sm text-base-content/70" data-testid="overview-waiting-unpaid">
              {copy(`next-publish.${p.unpaid}`)}
            </p>
          ) : held ? null : (
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-primary" data-testid="overview-waiting-when">
              <When goesLiveAt={page.goesLiveAt} timeZone={p.timeZone} now={p.now} />
            </p>
          )}
          {page.update ? <div className="flex"><KindChip update words={dayWords()} /></div> : null}
          <p className="line-clamp-2 min-w-0 font-bold" title={page.title} data-testid="overview-waiting-title">
            {page.title}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-start gap-2.5">
          <Link className="btn btn-soft btn-primary min-h-11" href={page.href} data-testid="overview-waiting-read">
            <Eye size={20} strokeWidth={1.75} aria-hidden />
            {copy(READ_ACTION)}
          </Link>
          <StopThisPage draftId={page.draftId} words={stopWords()} />
        </div>
        <p className="basis-full text-xs text-base-content/70" data-testid="overview-stop-note">
          {copy(page.update ? "overview.today.stop-note.update" : "overview.today.stop-note")}
        </p>
      </div>
    </section>
  );
}
