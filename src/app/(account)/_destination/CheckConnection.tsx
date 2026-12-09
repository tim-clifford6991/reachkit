// SPEC §5 — the "check connection" press, as both screens that offer it
// render it: `/setup/connect`, beside the record the step is about, and
// Settings, beside the record a host still waiting for DNS shows (#757,
// and #924 for where the first of the two now stands).
//
// One block, so the two screens cannot drift (#754's lesson): one Server
// Function, one mapping from what it answered to the line the founder reads.
// daisyUI in place — `btn`, `loading`, `alert` — and no wrapper around them.
//
// **Three answers stay three.** "Live", "waiting for DNS" and "nothing could
// be asked" each have their own line, and the third is never drawn as the
// second. A press inside the floor asked the vendor nothing: it draws the
// recorded answer and a fresh DNS line, beside a line saying when that
// answer was asked and when the founder may ask again, so an old answer is
// never passed off as a new one, and a press is never answered by a countdown alone.
//
// **The wait counts down, and the button waits with it** (issue 840). A
// press inside the floor starts a countdown to the moment the founder may
// ask again; the button is disabled until it reaches zero, then the line
// goes and the button comes back. "Nothing could be asked" says why: a
// deployment with no verification bound is told apart from a vendor that did
// not answer, and only the second tells the founder to try again.
//
// **Two steps, in order** (issue 856). The press asks public DNS first, and
// its line comes first: found and pointing here, found and pointing
// elsewhere (and where), or not yet. The domain list's line is the second
// step. Where the vendor says live, the DNS line is not drawn: the
// connection works, and a proxy's addresses are not worth a warning. A
// deployment with no verification bound says so only as the second step,
// in words that follow what the DNS step confirmed.
"use client";

import type React from "react";
import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { PublicDns } from "@/lib/publish/destinations/hosted/dns-check";
import { formatTime } from "../app/_shell/format";
import { checkConnection, type ConnectionCheck } from "./check-actions";
import type { DestinationWords } from "./words";

type Key = keyof DestinationWords;

const GOOD = "alert alert-success alert-soft text-sm";
const WAITING = "alert alert-warning alert-soft text-sm";
const NOT_ASKED = "alert alert-error alert-soft text-sm";

/** The press and its two answers about the host, in the words of the screen that draws it. */
export interface CheckKeys {
  button: Key;
  live: Key;
  pending: Key;
  pendingTitle?: Key;
  /** The press's mark, as the screen's board draws it; Settings' board draws none. */
  icon?: LucideIcon;
}

const SETTINGS_KEYS: CheckKeys = {
  button: "settings.destination.check.button",
  live: "settings.destination.check.live",
  pending: "settings.destination.check.pending-dns",
};

/** The line for an answer, or `null` where there is nothing to say here —
 *  `no_host` is an account whose Settings card is redrawn without this
 *  block. `id` names the outcome for the suites, never for the founder. */
function answerLine(answer: ConnectionCheck, words: CheckKeys): { key: Key; title?: Key; tone: string; id: string } | null {
  switch (answer.outcome) {
    case "asked":
    case "too_soon":
      if (answer.state === null) return null;
      if (answer.state === "live") return { key: words.live, tone: GOOD, id: "live" };
      // One line per answer: a record to fix or a lookup that failed says only that, and a record found is not "not found".
      if (answer.dns?.state === "points_elsewhere" || answer.dns?.state === "unknown") return null;
      return {
        key: words.pending,
        ...(words.pendingTitle && answer.dns?.state !== "points_here" ? { title: words.pendingTitle } : {}),
        tone: WAITING,
        id: "pending_dns",
      };
    case "could_not_ask":
      if (answer.because === "no_answer") {
        return { key: "settings.destination.check.could-not-ask", tone: NOT_ASKED, id: "could_not_ask" };
      }
      // Not set up on our side: the founder's part may already be done.
      return answer.dns?.state === "points_here"
        ? { key: "settings.destination.check.not-configured", tone: GOOD, id: "not_configured" }
        : { key: "settings.destination.check.not-configured.unconfirmed", tone: WAITING, id: "not_configured" };
    case "refused":
      if (answer.because === "no_host") return null;
      return { key: REFUSAL_COPY_KEY[answer.because], tone: NOT_ASKED, id: "refused" };
  }
}

/** The first step's line: what public DNS said about the record, or `null`
 *  where the press did not reach it, or the vendor has said live. */
function dnsLine(answer: ConnectionCheck, w: DestinationWords): { text: string; tone: string; id: PublicDns["state"] } | null {
  if (answer.outcome === "refused" || answer.dns === null) return null;
  if ((answer.outcome === "asked" || answer.outcome === "too_soon") && answer.state === "live") return null;
  const dns = answer.dns;
  switch (dns.state) {
    case "points_here":
      return { text: w["settings.destination.check.dns.points-here"], tone: GOOD, id: dns.state };
    case "points_elsewhere":
      return {
        text: fill(w["settings.destination.check.dns.points-elsewhere"], { target: dns.target }),
        tone: WAITING,
        id: dns.state,
      };
    case "not_yet":
      // The pending answer already says nothing is there yet.
      if ((answer.outcome === "asked" || answer.outcome === "too_soon") && answer.state !== null) return null;
      return { text: w["settings.destination.check.dns.not-yet"], tone: WAITING, id: dns.state };
    case "unknown":
      return { text: w["settings.destination.check.dns.unknown"], tone: NOT_ASKED, id: dns.state };
  }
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
      p.onAnswer?.(next);
    } catch {
      // The press did not complete: nothing was asked, and the founder is
      // told so rather than left with whatever was shown before.
      setAskAgainAt(null);
      setAnswer({ outcome: "could_not_ask", because: "no_answer", dns: null });
    } finally {
      setRunning(false);
    }
  }

  const line = answer === null ? null : answerLine(answer, keys);
  const dns = answer === null ? null : dnsLine(answer, w);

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
      {dns === null ? null : (
        <div role="status" className={dns.tone} data-testid="check-connection-dns" data-dns={dns.id}>
          {dns.text}
        </div>
      )}
      {line === null ? null : (
        <div role="status" className={line.tone} data-testid="check-connection-answer" data-outcome={line.id}>
          {line.title === undefined ? (
            w[line.key]
          ) : (
            <span>
              <strong className="block">{w[line.title]}</strong>
              {w[line.key]}
            </span>
          )}
        </div>
      )}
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
