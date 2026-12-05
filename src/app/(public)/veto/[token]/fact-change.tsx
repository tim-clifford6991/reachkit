// SPEC §7 *The veto window* — `/veto/{token}` for the Monday mail's *Stop This Change*: one changed fact, every page
// of it at once, in the page's own arms (`./arms.tsx`). Arriving reads; pressing stops (`fact-changes/stop.ts`).
import type React from "react";
import { redirect } from "next/navigation";
import { MessageCircleWarning } from "lucide-react";
import { formatTime } from "@/app/(account)/app/_shell/format";
import { stopFactChange, type FactStopRead } from "@/lib/fact-changes/stop";
import { formatMailDayMonth } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { vetoLinkPath } from "@/lib/publish/publishable";
import { localDay } from "@/lib/scan/weekly/week";
import { CHIP, Told, refusal, split, type Read } from "./arms";
import { StopButton } from "./StopButton";

const ELLIPSIS = "…";
// A changed fact never shows on This Week, so its arms sign in without promising it.
const SIGN_IN = (): string => copy("chrome.nav.signin");

const day = (at: Date, zone: string): string => formatMailDayMonth(localDay(at, zone));

/** The set's state as the page's own refusals read it: stopped is used, published is past its time. */
function asRead(read: FactStopRead | null): Exclude<Read, { ok: true }>["reason"] | null {
  if (read === null || (!read.ok && (read.reason === "unknown" || (read.reason === "closed" && read.at === null)))) return "unknown";
  return read.ok ? null : read.reason === "closed" ? "expired" : "used";
}

/** The ask, Stopped, already used, closed, failed, or a link we can't use. */
export function FactChange(p: { token: string; read: FactStopRead | null; pressed: boolean }): React.JSX.Element {
  const token = p.token;
  async function stop(): Promise<void> {
    "use server";
    // The page re-reads the set on the way back, so the reader is told what the store says now.
    await stopFactChange(token).catch(() => undefined);
    redirect(`${vetoLinkPath(token)}?done=1`);
  }
  const read = p.read, reason = asRead(read);
  if (read === null || !read.ok || reason !== null) {
    const { head, line, icon } = refusal(reason ?? "unknown");
    if (read?.ok === false && read.reason === "used" && p.pressed) return <Told confirmed head={copy("publish.veto.done.head")} line={null} message={copy("publish.veto.fact.done", { old: read.set.old })} page={null} signIn={SIGN_IN()} />;
    const message = read?.ok === false && read.reason === "used" ? copy("publish.veto.fact.used") : read?.ok === false && read.reason === "closed" && read.at !== null ? copy("publish.veto.fact.closed", { date: day(read.at, read.zone) }) : line;
    return <Told head={head} message={message} icon={icon} page={null} signIn={SIGN_IN()} />;
  }

  // A paused site's time will not hold, so the read gives none and none is said.
  const { set, n } = read, words = set.now.split(/\s+/), path = new URL(set.source).pathname;
  const when = set.at === null ? null : `${day(set.at, set.zone)}, ${formatTime(set.at, set.zone)}`;
  const form = (
    <form action={stop} className="flex flex-col gap-2">
      <StopButton label={copy("publish.veto.fact.action")} block ghost />
      {p.pressed ? null : <p className="text-base-content/70 text-sm">{copy(n === 1 ? "publish.veto.fact.consequence.one" : "publish.veto.fact.consequence", { n, old: set.old })}</p>}
    </form>
  );
  return split(
    <>
      <h1>{when === null ? copy("publish.veto.fact.action") : copy(n === 1 ? "publish.veto.fact.head.one" : "publish.veto.fact.head", { n, when })}</h1>
      <dl className="grid grid-cols-1 gap-2 text-sm">
        <dt className="text-base-content/70">{copy("publish.veto.fact.row.new")}</dt>
        <dd className="min-w-0 break-words">
          <q className="me-1">{words.length > 25 ? `${words.slice(0, 25).join(" ")}${ELLIPSIS}` : set.now}</q>
          <a href={set.source} className="link link-primary break-all">
            {path === "/" ? copy("mail.weekly.fact.home") : path}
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
      <p className="text-base-content/70 border-base-300 border-t pt-3 text-sm">{copy("publish.veto.ask.do-nothing")}</p>
    </>,
    null
  );
}
