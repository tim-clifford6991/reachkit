// SPEC §5 — Overview while the customer's address waits for its DNS record, as board OverviewDNS
// draws it: the head, the one setting in three steps with its values and the check, help with the
// step, and the first page waiting to go live. No line names a go-live time (Q11). A host live once
// and now broken draws the same card under the one broken sentence, without the first-time steps.
import type React from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { lineFor } from "@/lib/publish/destinations/view";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { CnameRecord, SendSteps } from "../../_destination/CnameRecord";
import { dayKeyOf } from "../calendar/dates";
import { CheckNow } from "./CheckNow";
import { checkWords } from "./words";
import type { AddressWaiting } from "./model";
import type { WaitingPage } from "./waiting";

const QUIET = "text-sm text-base-content/70";
/** A step's number tile; the last step's is the success check. */
const MARKER = "grid size-7 shrink-0 place-items-center rounded-field text-sm font-extrabold tabular-nums";
/** The needs-you ground: the warning tint laid on a white card, so the page's ground does not show through. */
const NEEDS_YOU = "card border border-warning/25 min-w-0 overflow-hidden bg-base-100";
const INNER = "rounded-box border border-warning/25 bg-base-100";

/** The site-local day the screen is on, counted from the day the address was
 *  set up as day 1; `null` where that day is not known. */
function connectDay(since: Date | null, today: Date, timeZone: string): number | null {
  if (since === null) return null;
  const days = (Date.parse(dayKeyOf(today, timeZone)) - Date.parse(dayKeyOf(since, timeZone))) / DAY_MS;
  return Number.isFinite(days) && days >= 0 ? days + 1 : null;
}

function Step(p: { marker: React.ReactNode; tone: string; title: string; line: string | null }): React.JSX.Element {
  return (
    <li className={`flex min-w-0 items-start gap-2.5 p-3.5 ${INNER}`} data-testid="connect-step">
      <span className={`${MARKER} ${p.tone}`}>{p.marker}</span>
      <span className="min-w-0 pt-1 text-sm">
        <strong>{p.title}</strong>
        {p.line === null ? null : (
          <>
            <br />
            <span className="text-base-content/70 wrap-anywhere">{p.line}</span>
          </>
        )}
      </span>
    </li>
  );
}

/** What the last check stored, said until a press answers: the line Settings says for it; `null` where no setting was
 *  seen, as the record says how long that takes, and once broken, as the head says it. */
function standingLine({ broken, reason }: AddressWaiting): string | null {
  const held = reason === "destination_rejected" || reason === "dns_elsewhere" || reason === "unreachable";
  return broken || !held ? null : copy(lineFor("pending_dns", reason));
}

export function ConnectAddress(p: {
  connect: AddressWaiting;
  /** The first page, in review, or `null` before it is written. */
  page: WaitingPage | null;
  timeZone: string;
  today: Date;
}): React.JSX.Element {
  const { record } = p.connect;
  const dot = p.connect.hostname.indexOf(".");
  const domain = p.connect.hostname.slice(dot + 1);
  const { broken } = p.connect;
  const words = checkWords();
  const day = broken ? null : connectDay(p.connect.since, p.today, p.timeZone);
  const head = broken ? "overview.connect.head.broken" : p.page === null ? "overview.connect.head" : "overview.connect.head.ready";
  const lead = broken
    ? copy("publish.destination.line.broken", { host: p.connect.hostname })
    : copy(p.page === null ? "overview.connect.lead" : "overview.connect.lead.ready");

  return (
    <>
      {/* Above the tabs, as every Overview board draws its head (`frame.ts`). */}
      <header className="-order-1 flex min-w-0 flex-col gap-1" data-testid="overview-head">
        <p className="eyebrow" data-testid="overview-day">
          {day === null ? copy("overview.connect.eyebrow.plain") : copy("overview.connect.day", { n: String(day) })}
        </p>
        <h1 className="min-w-0">{copy(head)}</h1>
        <p className="min-w-0 text-base-content/70" data-testid="overview-head-note">
          {lead}
        </p>
      </header>

      <section className={NEEDS_YOU} data-testid="overview-connect">
        <div className="card-body min-w-0 gap-4 bg-warning/8 p-4 sm:p-6">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-xs font-bold tracking-[0.1em] text-warning uppercase">{copy("overview.connect.eyebrow")}</p>
            <h2 className="text-xl font-bold tracking-tight">{copy(broken ? "overview.connect.title.broken" : "overview.connect.title")}</h2>
          </div>

          {broken ? null : <ol className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2.5" data-testid="connect-steps">
            <Step marker={1} tone="bg-primary text-primary-content" title={copy("overview.connect.step.open")} line={copy("overview.connect.step.open.line", { domain })} />
            <Step marker={2} tone="bg-primary text-primary-content" title={copy("overview.connect.step.paste")} line={null} />
            <Step
              marker={<Check aria-hidden size={16} strokeWidth={2.25} />}
              tone="bg-success text-success-content"
              title={copy("overview.connect.step.rest")}
              line={copy("overview.connect.step.rest.line", { host: p.connect.hostname })}
            />
          </ol>}

          <div className="rounded-box border border-base-300 bg-base-100 p-3 sm:p-4">
            <CnameRecord record={record} {...(broken ? { state: null } : {})} words={words} />
          </div>

          <CheckNow checkedAt={p.connect.checkedAt?.toISOString() ?? null} standing={standingLine(p.connect)} timeZone={p.timeZone} words={words} />

          <SendSteps host={record.name} again={broken} words={words} />
        </div>
      </section>

      <ConnectWaiting page={p.page} broken={broken} />
    </>
  );
}

/** The first page waiting to go live, and the line saying progress comes once one is, which a site once live is past. */
function ConnectWaiting(p: { page: WaitingPage | null; broken?: boolean }): React.JSX.Element {
  return (
    <>
      {p.page === null ? null : (
        <section className="card card-border min-w-0 bg-base-100" data-testid="overview-waiting">
          <div className="card-body min-w-0 gap-4 p-4 sm:p-5 md:grid md:grid-cols-2 md:items-center">
            {/* The page as readers will see it; its words are said beside it. */}
            {p.page.readerHost === null && p.page.lead === "" ? null : (
              <div className="mockup-browser min-w-0 border border-base-300" aria-hidden data-testid="overview-waiting-preview">
                <div className="mockup-browser-toolbar">
                  <div className="input w-full min-w-0">
                    <span className="truncate">{p.page.readerHost ?? ""}</span>
                  </div>
                </div>
                <div className="flex min-w-0 flex-col gap-2 border-t border-base-300 p-4 text-sm">
                  <p className="font-semibold">{p.page.title}</p>
                  <p className="line-clamp-3 text-base-content/70">{p.page.lead}</p>
                </div>
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-2">
            <p className="eyebrow">{copy("overview.connect.page.eyebrow")}</p>
            <p className="min-w-0 font-semibold wrap-anywhere" data-testid="overview-waiting-title">
              {p.page.title}
            </p>
            <Link className="link link-primary link-hover inline-flex min-h-11 items-center self-start text-sm font-semibold no-underline" href={p.page.href} data-testid="overview-waiting-read">
              {copy("overview.connect.page.read")}
            </Link>
            </div>
          </div>
        </section>
      )}

      {p.broken === true ? null : <p className={QUIET} data-testid="overview-progress-later">
        {copy("overview.connect.progress")}
      </p>}
    </>
  );
}
