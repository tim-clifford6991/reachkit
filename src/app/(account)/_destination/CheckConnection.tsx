// SPEC §5 — the "check connection" press, as both screens that offer it
// render it: `/setup/connect`, beside the record the step is about, and
// Settings, beside the record a host still waiting for DNS shows (#757,
// and #924 for where the first of the two now stands).
//
// One block, so the two screens cannot drift (#754's lesson): one Server
// Function, one mapping from what it answered to the line the founder reads.
// daisyUI in place — `btn`, `loading`, `alert` — and no wrapper around them.
//
// **One map** (`pressLines`), which Overview draws too: live alone; a vendor refusal alone, with the record it asks
// for; else what public DNS found, then the one wait line or why nothing could be asked. A press inside the floor
// learns nothing new: it keeps the lines on screen, counts down, and the button waits with it (issue 840).
"use client";

import type React from "react";
import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { PublicDns } from "@/lib/publish/destinations/hosted/dns-check";
import { nameInZone } from "@/lib/publish/destinations/hosted/dns-guide";
import type { TxtChallenge } from "@/lib/vendors/vercel/domains";
import { formatTime } from "../app/_shell/format";
import { checkConnection, type ConnectionCheck } from "./check-actions";
import { CopyValue } from "./CnameRecord";
import type { DestinationWords } from "./words";

type Key = keyof DestinationWords;

const GOOD = "alert alert-success alert-soft text-sm";
const WAITING = "alert alert-warning alert-soft text-sm";
const NOT_ASKED = "alert alert-error alert-soft text-sm";
const QUIET = "text-sm text-base-content/70";

/** The press and its live line, in the words of the screen that draws it. */
export interface CheckKeys {
  button: Key;
  live: Key;
  /** The press's mark, as the screen's board draws it; Settings' board draws none. */
  icon?: LucideIcon;
}

const SETTINGS_KEYS: CheckKeys = {
  button: "settings.destination.check.button",
  live: "settings.destination.check.live",
};

/** A press that threw is the vendor not answering, told the same way. */
export const NO_ANSWER: ConnectionCheck = { outcome: "could_not_ask", because: "no_answer", dns: null };

/** One line of an answer; `id` names it for the suites, never for the founder. */
export interface PressLine {
  text: string;
  tone: string;
  id: string;
  /** The second record, and the zone its name is typed in. */
  record?: TxtChallenge & { zone: string };
}

/** What public DNS said about the record. */
function dnsLine(dns: PublicDns, w: DestinationWords): PressLine {
  switch (dns.state) {
    case "points_here":
      return { text: w["settings.destination.check.dns.points-here"], tone: GOOD, id: dns.state };
    case "points_elsewhere":
      return { text: fill(w["settings.destination.check.dns.points-elsewhere"], { target: dns.target }), tone: WAITING, id: dns.state };
    case "proxied":
      return { text: w["settings.destination.check.dns.proxied"], tone: WAITING, id: dns.state };
    case "not_yet":
      return { text: w["settings.destination.check.dns.not-yet"], tone: WAITING, id: dns.state };
    case "unknown":
      return { text: w["settings.destination.check.dns.unknown"], tone: NOT_ASKED, id: dns.state };
  }
}

/** Every line a press answers, in order, for setup, Settings and Overview alike, so one state reads one way everywhere:
 *  live alone; a vendor refusal alone; else what DNS said, then the second step's word or the one wait line. `shown` is
 *  what is on screen: an unasked press keeps it, and with none says only what DNS did, never that all is done. */
export function pressLines(answer: ConnectionCheck, w: DestinationWords, live: Key, shown: readonly PressLine[]): readonly PressLine[] {
  if (answer.outcome === "too_soon" && shown.length > 0) return shown;
  if (answer.outcome === "refused") {
    return answer.because === "no_host" ? [] : [{ text: w[REFUSAL_COPY_KEY[answer.because]], tone: NOT_ASKED, id: "refused" }];
  }
  if (answer.outcome !== "could_not_ask" && answer.state === "live") return [{ text: w[live], tone: GOOD, id: "live" }];
  const hold = answer.outcome === "asked" ? answer.hold : undefined;
  if (hold?.why === "in_use") {
    const support = w["chrome.footer.contact.address"];
    return [{ text: fill(w["settings.destination.check.refused.in-use"], { host: hold.host, support }), tone: NOT_ASKED, id: "in_use" }];
  }
  // The challenge line calls the first record right, so it waits until DNS says so.
  if (hold?.why === "challenge" && answer.dns?.state === "points_here") {
    return [{ text: w["settings.destination.check.refused.challenge"], tone: WAITING, id: "challenge", record: { ...hold.record, zone: hold.zone } }];
  }
  const lines = answer.dns === null ? [] : [dnsLine(answer.dns, w)];
  if (answer.outcome === "too_soon" || hold?.why === "challenge") return lines;
  if (answer.outcome !== "could_not_ask") return [...lines, { text: w["settings.destination.check.wait"], tone: QUIET, id: "pending_dns" }];
  // Not set up on our side: the founder's part may already be done, and pressing again changes nothing (issue 840).
  if (answer.because === "no_answer") return [...lines, { text: w["settings.destination.check.could-not-ask"], tone: NOT_ASKED, id: "could_not_ask" }];
  return answer.dns?.state === "points_here"
    ? [...lines, { text: w["settings.destination.check.not-configured"], tone: GOOD, id: "not_configured" }]
    : [...lines, { text: w["settings.destination.check.not-configured.unconfirmed"], tone: WAITING, id: "not_configured" }];
}

/** The lines as drawn, with the vendor's record to copy under a challenge. */
export function PressAnswer(p: { lines: readonly PressLine[]; words: DestinationWords }): React.JSX.Element | null {
  const w = p.words;
  if (p.lines.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="check-connection-answer">
      {p.lines.map((line) => (
        <div key={line.id} role="status" className={`min-w-0 ${line.tone}`} data-line={line.id}>
          <span className="flex min-w-0 flex-col gap-2">
            {line.text}
            {line.record === undefined ? null : (
              <>
              <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3" data-testid="check-connection-record">
                {[
                  ["setup.destination.guide.field.type", line.record.type],
                  ["setup.destination.guide.field.name", nameInZone(line.record.name, line.record.zone)],
                  ["setup.destination.guide.field.value", line.record.value],
                ].map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt>{w[label as Key]}</dt>
                    <dd className="min-w-0 font-mono break-all">{value}</dd>
                    <dd>
                      <CopyValue text={value!} field={w[label as Key]} words={w} />
                    </dd>
                  </div>
                ))}
              </dl>
              <span className="wrap-anywhere">{fill(w["setup.destination.guide.full-name"], { host: line.record.name })}</span>
              </>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

/** A press refused before the vendor was asked. §5's two label refusals are
 *  the field's own lines; the address one is this press's. */
const REFUSAL_COPY_KEY = {
  not_a_label: "setup.destination.label.refused.invalid",
  taken: "setup.destination.label.refused.taken",
  address_unsaved: "setup.destination.check.address-unsaved",
} as const satisfies Record<string, Key>;

export function CheckConnection(p: {
  /** A host named before any destination row holds it — a label and the
   *  address it sits under. `null` is the case both shipped screens are in
   *  since #924: the row names the host, and the press asks about that.
   *  The Server Function still answers a draft, and refuses one that is not
   *  this founder's own address. */
  draft: { label: string; domain: string | null } | null;
  /** Told of each answer, so `/setup/connect` can draw the record's own
   *  word from it. Settings passes none: its card is redrawn from the row. */
  onAnswer?: (answer: ConnectionCheck) => void;
  /** The screen's own keys; Settings' where absent. */
  keys?: CheckKeys;
  words: DestinationWords;
  /** The press's classes where the screen draws it as its primary; Settings' soft button where absent. */
  pressClass?: string;
  /** Runs before the press asks; `false` asks nothing. Setup saves its last step here. */
  prepare?: () => Promise<boolean>;
  /** The press's test hook where the screen names it as its own primary. */
  pressTestId?: string;
}): React.JSX.Element {
  const keys = p.keys ?? SETTINGS_KEYS;
  const w = p.words;
  const Mark = keys.icon;
  const [running, setRunning] = useState(false);
  const [answer, setAnswer] = useState<ConnectionCheck | null>(null);
  const [lines, setLines] = useState<readonly PressLine[]>([]);
  /** When, by this browser's clock, the founder may ask again — `null`
   *  while nothing is being waited out. Counted from the server's
   *  `askAgainInS` rather than its `askAgainAt`, so a clock that disagrees
   *  with the server's cannot stretch or skip the wait. */
  const [askAgainAt, setAskAgainAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (askAgainAt === null) return;
    const tick = setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= askAgainAt) setAskAgainAt(null);
    }, 1000);
    return () => clearInterval(tick);
  }, [askAgainAt]);

  const askAgainInS = askAgainAt === null ? 0 : Math.ceil((askAgainAt - now) / 1000);
  const waiting = askAgainAt !== null && askAgainInS > 0;

  async function press(): Promise<void> {
    setRunning(true);
    try {
      if (p.prepare !== undefined && !(await p.prepare())) return;
      const next = await checkConnection({ draft: p.draft, redraw: p.onAnswer === undefined });
      if (next.outcome === "too_soon") {
        const at = Date.now();
        setNow(at);
        setAskAgainAt(at + next.askAgainInS * 1000);
      } else {
        setAskAgainAt(null);
      }
      setAnswer(next);
      setLines((shown) => pressLines(next, w, keys.live, shown));
      p.onAnswer?.(next);
    } catch {
      // The press did not complete: nothing was asked, and the founder is
      // told so rather than left with whatever was shown before.
      setAskAgainAt(null);
      setAnswer(NO_ANSWER);
      setLines(pressLines(NO_ANSWER, w, keys.live, []));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="check-connection">
      <button
        type="button"
        className={`${p.pressClass ?? "btn btn-soft btn-primary btn-sm self-start"}${waiting ? " btn-disabled" : ""}`}
        disabled={running || waiting}
        onClick={() => {
          void press();
        }}
        data-testid={p.pressTestId ?? PRESS_TEST_ID}
      >
        {running ? (
          <span className="loading loading-spinner loading-xs" aria-hidden />
        ) : Mark === undefined ? null : (
          <Mark aria-hidden size={16} strokeWidth={1.75} />
        )}
        {w[keys.button]}
      </button>
      <PressAnswer lines={lines} words={w} />
      {!waiting || answer?.outcome !== "too_soon" ? null : (
        <div role="status" className="alert alert-soft text-sm" data-testid="check-connection-too-soon">
          {fill(w["settings.destination.check.too-soon"], {
            time: formatTime(new Date(answer.checkedAt), Intl.DateTimeFormat().resolvedOptions().timeZone),
            seconds: askAgainInS,
          })}
        </div>
      )}
    </div>
  );
}

/** The press's default test hook. Not a sentence. */
const PRESS_TEST_ID = "check-connection-press";
