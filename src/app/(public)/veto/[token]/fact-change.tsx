// SPEC §7 *The veto window* — `/veto/{token}` for the Monday mail's *Stop This Change*: one changed fact, every page
// of it at once. The same column and chrome as the page's own arms; arriving reads, pressing stops (`fact-changes/stop.ts`).
import type React from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Check, CircleQuestionMark, CircleStop, Clock, MessageCircleWarning, type LucideIcon } from "lucide-react";
import { formatTime } from "@/app/(account)/app/_shell/format";
import { stopFactChange, type FactStopRead } from "@/lib/fact-changes/stop";
import { formatMailDayMonth } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { vetoLinkPath } from "@/lib/publish/publishable";
import { localDay } from "@/lib/scan/weekly/week";
import { StopButton } from "./StopButton";

const COLUMN = "flex w-full max-w-100 flex-col gap-5";
const ELLIPSIS = "\u2026";
const CHIP = "grid size-12 flex-none place-items-center rounded-box";

const day = (at: Date, zone: string): string => formatMailDayMonth(localDay(at, zone));

/** The arm the read and the press call for: the ask, Stopped, already used, closed, failed, or a link we can't use. */
export function FactChange(p: { token: string; read: FactStopRead | null; pressed: boolean }): React.JSX.Element {
  const token = p.token;
  async function stop(): Promise<void> {
    "use server";
    // The page re-reads the set on the way back, so the reader is told what the store says now.
    await stopFactChange(token).catch(() => undefined);
    redirect(`${vetoLinkPath(token)}?done=1`);
  }
  const read = p.read;
  if (read === null || (!read.ok && (read.reason === "unknown" || (read.reason === "closed" && read.at === null)))) return told(copy("publish.veto.unknown.head"), copy("publish.veto.unknown"), CircleQuestionMark);
  if (!read.ok && read.reason === "closed") return told(copy("publish.veto.closed.head"), copy("publish.veto.fact.closed", { date: day(read.at!, read.zone) }), Clock);
  if (!read.ok) return p.pressed ? told(copy("publish.veto.done.head"), copy("publish.veto.fact.done", { old: read.set.old }), Check, true) : told(copy("publish.veto.used.head"), copy("publish.veto.fact.used"), CircleStop);

  const { set, n } = read, words = set.now.split(/\s+/);
  const when = set.at === null ? null : `${day(set.at, set.zone)}, ${formatTime(set.at, set.zone)}`;
  const form = (
    <form action={stop} className="flex flex-col gap-2">
      <StopButton label={copy("publish.veto.fact.action")} block ghost />
      {p.pressed ? null : <p className="text-base-content/70 text-sm">{copy(n === 1 ? "publish.veto.fact.consequence.one" : "publish.veto.fact.consequence", { n, old: set.old })}</p>}
    </form>
  );
  return column(
    <>
      <h1>{when === null ? copy("publish.veto.fact.action") : copy(n === 1 ? "publish.veto.fact.head.one" : "publish.veto.fact.head", { n, when })}</h1>
      <dl className="grid grid-cols-1 gap-2 text-sm">
        <dt className="text-base-content/70">{copy("publish.veto.fact.row.new")}</dt>
        <dd className="min-w-0 break-words">
          <q className="me-1">{words.length > 25 ? `${words.slice(0, 25).join(" ")}${ELLIPSIS}` : set.now}</q>
          <a href={set.source} className="link link-primary break-all">
            {new URL(set.source).pathname}
          </a>
        </dd>
        <dt className="text-base-content/70">{copy("publish.veto.fact.row.old")}</dt>
        <dd>{set.old}</dd>
      </dl>
      {p.pressed ? (
        <div role="alert" className="rounded-box border-base-300 flex flex-col gap-3 border p-4">
          <span className={`${CHIP} border-warning text-warning border`}>
            <MessageCircleWarning size={20} strokeWidth={1.75} aria-hidden />
          </span>
          <h2 className="text-xl">{copy("publish.veto.failed.head")}</h2>
          <p>{copy("publish.veto.fact.failed")}</p>
          {when === null ? null : <p className="rounded-box bg-base-200 px-3 py-2 text-sm">{copy("publish.veto.failed.still", { when })}</p>}
          {form}
        </div>
      ) : (
        form
      )}
      <p className="text-base-content/70 border-base-300 border-t pt-3 text-sm">
        {copy("publish.veto.ask.do-nothing")}
        <Link href="/signin" className="link link-primary ms-1 font-semibold">
          {copy("publish.veto.ask.signin")}
        </Link>
      </p>
    </>
  );
}

/** The page's single column, as its refusals draw it: no page beside it, since a change spans many. */
function column(body: React.ReactNode): React.JSX.Element {
  return (
    <div className="grid grid-cols-1">
      <main className="bg-base-100 flex items-center justify-center px-4 py-12 sm:px-8 lg:px-18 lg:py-16">
        <div className={COLUMN}>{body}</div>
      </main>
    </div>
  );
}

/** A line in place of the ask: Stopped in the success tint, anything else on a neutral mark. */
function told(head: string, line: string, Icon: LucideIcon, done = false): React.JSX.Element {
  return column(
    <>
      <span className={`${CHIP} ${done ? "bg-success/10 text-success" : "bg-base-200 text-base-content/70"}`}>
        <Icon size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <div role={done ? "status" : undefined} className="flex flex-col gap-2">
        <h1 className="text-xl">{head}</h1>
        <p>{line}</p>
      </div>
      <Link href="/signin" className="btn btn-soft btn-primary min-h-11 self-start">
        {copy("publish.veto.calendar")}
      </Link>
    </>
  );
}
