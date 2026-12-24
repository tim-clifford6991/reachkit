// BUILD §4.1 — the scanning arm's named stages
//
// REQ-003 c1: named stages that advance as work completes — never an
// unlabelled spinner and never an indeterminate bar alone.
//
// **Each finished stage carries the time it took** (UI-SPEC S3, issue
// #352), measured in the browser from the event that started it to the one
// that finished it, and the running stage carries when it started. Both are
// elapsed times, never a countdown, a percentage or an estimate. A stage
// whose start this page did not see, or that took under a second as a
// replayed log does, carries no figure rather than a 0.
//
// REQ-001 c9: arriving on a shared link starts a scan with no further
// action from the visitor. The post happens **on first frame, in the
// browser** and never during server render — a server render that started
// a scan would start one for every crawler, prefetch and refresh.
//
// REQ-003 c3: the ending event swaps the report in without a reload. This
// component asks the router to re-render the route rather than reloading
// the document: the server resolves the address again, now finds a stored
// report, and the `report` arm replaces this one in place.
//
// One row per stage, as board PubScanning draws it: a bead with the stage's
// lucide icon (a check once finished), its words, and its status.
//
// The stream is `GET /api/scan/{scanId}/progress` (server-sent events),
// which serialises `@/lib/scan/stages`' own `StageEvent` verbatim.
//
// **`StageName` is imported as a type and never as a value.**
// `src/lib/scan/stages.ts` imports `dbAdmin`, and through it
// `src/lib/config/env.ts`, which parses the server's environment at module
// load — a value import of `STAGES` from a `"use client"` module would
// drag the admin database client and the whole server environment into the
// browser bundle. The six handles are the keys of `STAGE_ICON` below, whose
// `satisfies Record<StageName, LucideIcon>` is the compile-time guarantee
// that they are exactly the six the engine declares: a seventh stage
// added there fails this file's build until it has an icon here, and
// `words.ts` until it has its words.
"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Globe, Search, ShieldCheck, Sparkles, TrendingUp, Users, type LucideIcon } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { TIMING } from "@/lib/config/constants";
import type { StageEvent, StageName, StageSummary } from "@/lib/scan/stages";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { StartScanResponse } from "@/app/api/scan/route";
import type { ProgressWords } from "./words";

/** Each stage's bead, the same icon as the report card it fills. */
const STAGE_ICON = {
  reading_your_site: Globe,
  reading_access_rules: ShieldCheck,
  reading_your_market: Users,
  checking_your_presence: Search,
  asking_the_twelve: Sparkles,
  scoring: TrendingUp,
} as const satisfies Record<StageName, LucideIcon>;

const BEAD: Record<StageState, string> = {
  done: "badge-soft badge-success",
  active: "bg-primary text-primary-content border-primary",
  pending: "border-base-300 text-base-content/70 bg-transparent border-[1.5px]",
};
const ROW: Record<StageState, string> = {
  done: "",
  active: "bg-primary/10 rounded-field -mx-3.5 border-transparent px-3.5",
  pending: "",
};
const TITLE: Record<StageState, string> = { done: "font-semibold", active: "font-bold", pending: "text-base-content/70" };
const STATUS: Record<StageState, string> = {
  done: "badge-success badge-soft",
  active: "badge-primary badge-soft",
  pending: "badge-ghost",
};

/** The six, in the order `STAGE_ICON` declares them — which is
 *  `src/lib/scan/stages.ts`'s own `STAGE_ORDER`, transcribed once and
 *  checked against the union by the `satisfies` above. */
const STAGES = Object.keys(STAGE_ICON) as readonly StageName[];

function isStageEvent(value: unknown): value is StageEvent {
  return typeof value === "object" && value !== null;
}

/** What the stream has said so far: which stages finished, which one is
 *  running, and how long each finished one took.
 *
 *  Lifted out of `ScanProgress` by #935 so the scanning screen can read
 *  the same facts the steps list reads — SPEC §2 Report fills in as it runs puts the
 *  report's sections beside the stages, each held by a `skeleton` until
 *  its own stage finishes, and a second subscription to the same stream
 *  would be a second answer to "where is this scan". One stream, one
 *  state, two readers. */
export interface ScanStages {
  readonly done: ReadonlySet<StageName>;
  readonly active: StageName | undefined;
  /** Whole seconds each finished stage took, where this page saw it start. */
  readonly elapsed: Readonly<Record<string, number>>;
  /** Whole seconds from this page's first frame to each stage's start. */
  readonly entered: Readonly<Record<string, number>>;
  /** The page's first frame, in the browser's clock. */
  readonly startedAt: number;
  /** The press found a current report that a reload did not bring: the cached copy is still the old one. */
  readonly stale: boolean;
  /** What the finished stages found, the last value of each field kept. */
  readonly found: StageSummary;
  /** The stream failed, ended without a report or outran its ceiling, and the one refresh still found the scan running. */
  readonly stalled: boolean;
  /** The scan itself ended without a report; a dropped stream may still have one running. */
  readonly failed: boolean;
  /** A scan id is known, so a stall means a scan is running rather than never started. */
  readonly claimed: boolean;
}

/** A stage's state on screen: finished, running, or not reached. */
export type StageState = "done" | "active" | "pending";

export function stageState(stages: ScanStages, stage: StageName): StageState {
  return stages.done.has(stage) ? "done" : stage === stages.active ? "active" : "pending";
}

/** Whole seconds as the board writes an offset: 0:12, 1:05. */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The waits between asks for the page after a report's ending: the writer's clear can land after the ending reaches this view. */
const SETTLE_MS = [1000, 2000, 4000, 8000, 8000] as const;

/** Loads the page once more per domain and tab; `false` where it already did, or the tab keeps no storage. */
function reloadOnce(domain: string): boolean {
  try {
    const mark = `rk-current:${domain}`;
    if (sessionStorage.getItem(mark) !== null) {
      sessionStorage.removeItem(mark);
      return false;
    }
    sessionStorage.setItem(mark, "1");
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export function useScanStages(p: {
  domain: CanonicalDomain;
  /** Present when the address already knew which scan is running. Absent
   *  on the `starting` arm, where this hook claims one. */
  scanId?: string;
  /** `false` where the caller already holds a reading from elsewhere.
   *  A hook cannot be called conditionally, so the switch is here: nothing
   *  is claimed and nothing is subscribed to, and the reading returned is
   *  the empty one the caller will discard. */
  enabled?: boolean;
}): ScanStages {
  const enabled = p.enabled !== false;
  // This frame claimed its own scan, so a reload of it presses again and meets the report.
  const pressed = p.scanId === undefined;
  const router = useRouter();
  const [scanId, setScanId] = useState<string | undefined>(p.scanId);
  const [stale, setStale] = useState(false);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settling.current), []);
  const [done, setDone] = useState<ReadonlySet<StageName>>(new Set());
  const [active, setActive] = useState<StageName | undefined>(undefined);
  /** Whole seconds from this component's first frame to each stage's own
   *  ending event. `useState`'s initialiser runs once, in the browser. */
  const [startedAt] = useState<number>(() => Date.now());
  const [elapsed, setElapsed] = useState<Readonly<Record<string, number>>>({});
  const [entered, setEntered] = useState<Readonly<Record<string, number>>>({});
  const enteredAt = useRef<Record<string, number>>({});
  const [found, setFound] = useState<StageSummary>({});
  const [refreshing, startRefresh] = useTransition();
  const [stalled, setStalled] = useState(false);
  const [failed, setFailed] = useState(false);
  const asked = useRef(false);
  // Once only: a failing route is asked again by the visitor's reload, never by a loop.
  const stall = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    setStalled(true);
    startRefresh(() => router.refresh());
  }, [router]);

  // First frame, browser only: claim a scan if the address did not hand
  // one over. `location` is the canonical address and is ignored here —
  // this component is already rendering at it.
  useEffect(() => {
    if (!enabled) return;
    if (scanId !== undefined) return;
    let cancelled = false;
    void (async () => {
      let body: StartScanResponse;
      try {
        const response = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ value: p.domain }),
        });
        body = (await response.json()) as StartScanResponse;
      } catch {
        if (!cancelled) stall();
        return;
      }
      if (cancelled) return;
      if (body.ok && body.scanId !== undefined) {
        setScanId(body.scanId);
        return;
      }
      // The press says why it refused, on its own page; with no refusal the report is current, so the address is read again.
      if (body.ok && body.refused !== undefined) router.replace(`/scan/refused?domain=${p.domain}`);
      // The press cleared the stale copy, so the page is loaded once; still stale after that, the view links to it.
      else if (body.ok && body.current === true) setStale(!reloadOnce(p.domain));
      else router.refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, p.domain, router, scanId, stall]);

  useEffect(() => {
    if (!enabled) return;
    if (scanId === undefined) return;
    const source = new EventSource(`/api/scan/${scanId}/progress`);
    source.onmessage = (message: MessageEvent<string>) => {
      const parsed: unknown = JSON.parse(message.data);
      if (!isStageEvent(parsed)) return;
      if ("ending" in parsed) {
        asked.current = true;
        source.close();
        router.refresh();
        if (parsed.ending.kind !== "report") {
          setStalled(true);
          setFailed(true);
          return;
        }
        // Asked again until the report's view replaces this one, which clears the timer; a frame that pressed and is still here reloads.
        const settle = (i: number): void => {
          settling.current = setTimeout(() => {
            if (i === SETTLE_MS.length - 1) {
              if (pressed) window.location.reload();
              else setStalled(true);
              return;
            }
            router.refresh();
            settle(i + 1);
          }, SETTLE_MS[i]);
        };
        settle(0);
        return;
      }
      if ("stage" in parsed) {
        const event = parsed;
        const now = (Date.now() - startedAt) / 1000;
        if (event.done) {
          setDone((previous) => new Set(previous).add(event.stage));
          const summary = event.summary;
          if (summary !== undefined) setFound((previous) => ({ ...previous, ...summary }));
          const start = enteredAt.current[event.stage];
          const took = start === undefined ? 0 : Math.round(now - start);
          if (took >= 1) setElapsed((previous) => (event.stage in previous ? previous : { ...previous, [event.stage]: took }));
          setActive((current) => (current === event.stage ? undefined : current));
        } else {
          enteredAt.current[event.stage] ??= now;
          setEntered({ ...enteredAt.current });
          setActive(event.stage);
        }
      }
    };
    // A 404 or a dropped route closes the source; a blip leaves it reconnecting on its own.
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) stall();
    };
    return () => {
      source.close();
    };
  }, [enabled, pressed, router, scanId, startedAt, stall]);

  // One heartbeat past the scan's own ceiling with no ending, the stream is not going to end it.
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(stall, (TIMING.reportCeilingS + TIMING.progressHeartbeatS) * 1000);
    return () => clearTimeout(timer);
  }, [enabled, stall]);

  const claimed = scanId !== undefined || p.scanId !== undefined;
  return { done, active, elapsed, entered, startedAt, found, stale, stalled: stalled && !refreshing, failed, claimed };
}

/** The named stages themselves: daisyUI `steps steps-vertical` in the
 *  route (DESIGN rule 1), each finished one carrying the time it took.
 *
 *  Takes the reading rather than subscribing, where a caller already has
 *  one — the scanning screen reads the stream once and hands the same
 *  reading to this list and to the report's skeletons. Where no reading is
 *  passed it subscribes itself and says the wait's line above the list; a
 *  stall replaces both, so no stage reads as running after the scan ended.
 *  `failed` is the line for a scan that ended without a report. */
export function ScanProgress(
  p: { domain: CanonicalDomain; words: ProgressWords } & (
    | { stages: ScanStages; scanId?: undefined; running?: undefined; failed?: undefined }
    | { stages?: undefined; scanId: string; running: string; failed?: string }
  )
): React.JSX.Element {
  const w = p.words;
  // Hooks are unconditional: the hook runs either way, and its own
  // subscription is skipped where a reading was passed in.
  const own = useScanStages({ domain: p.domain, scanId: p.scanId, enabled: p.stages === undefined });
  const stages = p.stages ?? own;

  const list = (
    <ol className="flex flex-col" data-testid="scan-stages">
      {STAGES.map((stage) => {
        const seconds = stages.elapsed[stage];
        const from = stages.entered[stage];
        const state = stageState(stages, stage);
        const Icon = state === "done" ? Check : STAGE_ICON[stage];
        return (
          <li
            key={stage}
            className={`border-base-300 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t py-3 ${ROW[state]} ${state === "done" ? "motion-safe:animate-rise" : ""}`}
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
          >
            {/* A stage rises into its finished state as it finishes (the calm layer's motion, #1059); reduced motion draws it in place. */}
            <span aria-hidden className={`badge size-8 flex-none rounded-full p-0 ${BEAD[state]}`}>
              <Icon size={16} strokeWidth={1.75} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={TITLE[state]}>{w.stage[stage].title}</span>
              <span className="text-base-content/70 text-xs">{w.stage[stage].line}</span>
            </span>
            {/* On a phone every status sits under its stage's words, so the title keeps the row's width and a stage finishing never changes its row's height. */}
            <span className="flex basis-full items-center gap-2.5 ps-11 sm:basis-auto sm:flex-col sm:items-end sm:gap-0.5 sm:ps-0">
              <span className={`badge badge-sm ${STATUS[state]}`}>{w.status[state]}</span>
              {/* Only a finished stage has a duration and only the running one a start; a stage ahead has neither. */}
              {state === "done" && seconds !== undefined ? (
                <span className="num text-base-content/70 text-xs">{fill(w.elapsed, { seconds: String(seconds) })}</span>
              ) : null}
              {state === "active" && from !== undefined ? (
                <span className="num text-base-content/70 text-xs">{fill(w.started, { time: clock(Math.round(from)) })}</span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
  if (p.stages !== undefined) return list;
  return (
    <>
      <p role="status">{!stages.stalled ? p.running : stages.failed ? (p.failed ?? w.stalled) : w.stalled}</p>
      {stages.stalled ? null : list}
    </>
  );
}
