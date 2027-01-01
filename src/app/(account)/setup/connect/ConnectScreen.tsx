// SPEC §5 — Connect, the DNS record, as plate F7 lays it out: the record to copy beside the
// week that needs nothing more, and doing it later beside the press that checks it in the bar at
// the foot.
//
// The record and the check are the blocks Settings draws (`CnameRecord`,
// `CheckConnection`), and the check speaks this screen's words. *Do this later* is a real way
// out: the record stays on Overview and in Settings until the host is live.
//
// daisyUI in the route (DESIGN rule 1); lucide at stroke 1.75. Values wrap rather than scroll.
"use client";

import type React from "react";
import { useState } from "react";
import { RefreshCcw } from "lucide-react";
import { Surface } from "@/ui/layout";
import { fill } from "@/lib/presentation/copy/fill";
import { ENTER_PUBLIC } from "@/ui/motion";
import type { DnsRecord } from "@/lib/publish/setup/cards";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import { CheckConnection } from "../../_destination/CheckConnection";
import { BAR, BODY, CONNECT_ARMS, FRAME, PRIMARY, QUESTION_HEAD } from "../frame";
import { SetupHeader } from "../SetupHeader";
import { PassStatusLine } from "../PassStatusLine";
import type { ConnectModel } from "../_setup/connect";
import { ConnectBar, DnsCard, WeekCard } from "./parts";
import type { ConnectWords } from "../words";

/** The step this screen belongs to: a step handle, not a sentence. */
const STEP = "publishing" as const;
/** What the check says once the address is live. */
const CONNECTED = "setup.connect.connected" as const;

/** Setup's second step, and where a founder comes back to from Overview or Settings until the address is live. */
export function ConnectScreen(p: { hostname: string; record: DnsRecord; added: boolean; publishTime: string | null; pass: ConnectModel["pass"]; freePage: ConnectModel["freePage"]; google: React.ReactNode; words: ConnectWords }): React.JSX.Element {
  const w = p.words;
  // What the founder's own press last said; `undefined` is "not asked".
  const [state, setState] = useState<HostnameState | undefined>(undefined);
  const [added, setAdded] = useState(p.added);
  const live = state === "live";

  return (
    <div className={`${ENTER_PUBLIC} ${FRAME}`}>
      <SetupHeader step={STEP} words={w}>
        {p.freePage === null ? <PassStatusLine {...p.pass} words={w} /> : null}
      </SetupHeader>
      <Surface arms={CONNECT_ARMS}>
        <main className={`${BODY} lg:grid-cols-2 lg:items-start`} data-testid="setup-connect" data-live={live} data-host={p.hostname}>
          <div className="grid min-w-0 gap-6">
            <div className={QUESTION_HEAD}>
              <h1 className="text-(length:--h1) leading-tight tracking-[-0.03em]">{w["setup.connect.title"]}</h1>
              <p className="text-base-content/80 wrap-anywhere">{p.freePage === null ? w["setup.step.publishing.line"] : fill(w[p.freePage.first ? "flow.setup.connect" : "flow.setup.connect.unsettled"], { title: p.freePage.title })}</p>
            </div>
            <DnsCard record={p.record} added={added} {...(state === undefined ? {} : { state })} words={w} />
          </div>
          <div className="grid min-w-0 content-start gap-6">
            <WeekCard time={p.publishTime} words={w} />
            {p.google}
          </div>
        </main>
      </Surface>

      {/* The press is the screen's one primary, pinned in the bar like every setup step's (SPEC §5). */}
      <footer className={BAR}>
        <ConnectBar live={live} words={w}>
          <CheckConnection
            live={CONNECTED}
            icon={RefreshCcw}
            words={w}
            pressClass={live ? "hidden" : PRIMARY}
            onAnswer={(answer) => {
              if (answer.outcome === "asked") setState(answer.state);
              const seen = answer.outcome === "refused" ? undefined : answer.dns?.state;
              if (seen !== undefined && seen !== "unknown") setAdded(seen !== "not_yet");
            }}
          />
        </ConnectBar>
      </footer>
    </div>
  );
}
