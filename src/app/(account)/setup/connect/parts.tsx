// SPEC §5 — the parts setup's Connect step and `/setup/connect`
// both draw, as plate F7 lays them out: the record to add, the send to a web person, the week that needs nothing more,
// and the foot bar with doing it later beside the check. daisyUI and lucide only.
"use client";

import type React from "react";
import Link from "next/link";
import { Check, RefreshCcw } from "lucide-react";
import { WEEK_PLAN } from "@/lib/config/constants";
import { fill } from "@/lib/presentation/copy/fill";
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import type { CheckKeys } from "../../_destination/CheckConnection";
import { CnameRecord, SendSteps } from "../../_destination/CnameRecord";
import { PRIMARY, QUIET, REGION } from "../frame";
import type { ConnectWords } from "../words";

/** Where doing it later leads. An internal route name, not a sentence. */
export const APP_PATH = "/app";

const ICON = { strokeWidth: 1.75, "aria-hidden": true } as const;
const BOX = "card border border-base-300 bg-base-100 shadow-(--shadow-card)";
const LATER = "btn btn-ghost h-11 shrink-0 text-(length:--t-body) text-primary";
/** Two rows on a phone (doing it later over Back and the check), one row from `lg`, on the two columns' measure. */
const CONNECT_BAR = "mx-auto grid w-full max-w-[calc(var(--w-wide)+2rem)] min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 lg:flex";

const WEEK_LINES = [
  "setup.connect.week.1",
  "setup.connect.week.2",
  "setup.connect.week.3",
] as const satisfies readonly (keyof ConnectWords)[];

/** The press and its live line. */
export const CHECK_KEYS: CheckKeys = {
  button: "setup.connect.check",
  live: "setup.connect.connected",
  icon: RefreshCcw,
};

/** The record to add, and the send for whoever adds it. `name` stands in the Name row where the founder still chooses the label. */
export function DnsCard(p: { record: DnsRecord; added?: boolean; state?: HostnameState; name?: React.ReactNode; prepare?: () => Promise<boolean>; words: ConnectWords }): React.JSX.Element {
  return (
    <section className={BOX} data-testid="setup-dns">
      <div className="card-body gap-4 p-5">
        <CnameRecord level={2} record={p.record} added={p.added === true} name={p.name} {...(p.state === undefined ? {} : { state: p.state })} words={p.words} />
        {p.state === "live" ? null : <SendSteps host={p.record.name} {...(p.prepare === undefined ? {} : { prepare: p.prepare })} words={p.words} />}
      </div>
    </section>
  );
}

/** The bar's way out: later while waiting, onward once connected. */
const ONWARD = { later: "setup.connect.later", live: "setup.connect.onward.live" } as const satisfies Record<string, keyof ConnectWords>;

/** Doing it later, or going on once connected: setup's `onLater` saves the step first; without it this is a plain link to the app. */
function Onward(p: { word: keyof ConnectWords; words: ConnectWords; className: string; onLater?: () => void; busy?: boolean }): React.JSX.Element {
  return p.onLater === undefined ? (
    <Link className={p.className} href={APP_PATH} data-testid="setup-connect-later-action">
      {p.words[p.word]}
    </Link>
  ) : (
    <button type="button" className={p.className} disabled={p.busy} onClick={p.onLater} data-testid="setup-connect-later-action">
      {p.words[p.word]}
    </button>
  );
}

/** The foot bar: Back, doing it later with the line saying why that is fine, and the check as the one primary.
 *  Once connected, going on is the primary and the press steps aside; `children` is the check, its answers beneath it. */
export function ConnectBar(p: {
  back?: React.ReactNode;
  live: boolean;
  onLater?: () => void;
  busy?: boolean;
  words: ConnectWords;
  children: React.ReactNode;
}): React.JSX.Element {
  const w = p.words;
  const onward = { ...(p.onLater === undefined ? {} : { onLater: p.onLater }), ...(p.busy === undefined ? {} : { busy: p.busy }) };
  return (
    <div className={CONNECT_BAR} data-frame={REGION.bar}>
      {p.back ?? null}
      {p.live ? null : (
        <div className="col-span-2 flex min-w-0 items-center justify-between gap-3 max-lg:order-first lg:ms-auto">
          <p className={QUIET} data-testid="setup-connect-later">
            {w["setup.connect.skipping"]}
          </p>
          <Onward word={ONWARD.later} words={w} className={LATER} {...onward} />
        </div>
      )}
      <div className={`grid min-w-0 justify-items-end gap-2 ${p.back === undefined ? "col-span-2" : ""} ${p.live ? "lg:ms-auto" : ""}`}>
        {p.live ? <Onward word={ONWARD.live} words={w} className={PRIMARY} {...onward} /> : null}
        {p.children}
      </div>
    </div>
  );
}

/** The week after setup, which needs nothing more. `time` is the site's publish time; unread, its line is not drawn. */
export function WeekCard(p: { time: string | null; words: ConnectWords }): React.JSX.Element {
  const w = p.words;
  return (
    <section className="card border border-(--ok-line) bg-(--ok-bg)" data-testid="setup-connect-week">
      <div className="card-body gap-4 p-5">
        <h2 className="text-(length:--h3)">{w["setup.next.after"]}</h2>
        <ul className="grid gap-3">
          {WEEK_LINES.map((line) =>
            line === "setup.connect.week.2" && p.time === null ? null : (
              <li key={line} className="flex gap-2.5">
                <Check {...ICON} size={20} className="mt-0.5 shrink-0 text-success" />
                <span>{fill(w[line], { time: p.time ?? "", weekPages: WEEK_PLAN.days })}</span>
              </li>
            )
          )}
        </ul>
      </div>
    </section>
  );
}
