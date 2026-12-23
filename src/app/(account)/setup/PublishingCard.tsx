// SPEC §5 — setup's Connect step, as plate F7 draws it on one screen: the
// question, then the record to paste (its Name row is the label the founder
// chooses). The week after stands beside
// them from `lg`; doing it later is the foot bar's. No mode pair:
// Autopilot is the only mode (SPEC §7, #476). The record no longer waits for
// a screen of its own after setup (#2270, superseding #924's separate step);
// `/setup/connect` stays the way back to it from Overview and Settings.
//
// The label is the form's, because the step's save stores it. This card holds whether the label is refused, and asks the
// server whether anyone else already serves at it.
"use client";

import type React from "react";
import { useId, useRef, useState } from "react";
import type { SetupWords } from "./words";
import { dnsRecordFor, type DnsPending } from "@/lib/publish/setup/cards";
import { checkLabel, type LabelRefusal } from "@/lib/publish/destinations/hosted/label";
import type { HostnameState } from "@/lib/publish/destinations/hosted/hostname";
import { checkSubdomainLabel } from "./label-actions";
import { DnsCard, WeekCard } from "./connect/parts";

/** SPEC §5's two refusals, the same two keys the submit's own resolve to. */
const LABEL_REFUSAL_COPY = {
  not_a_label: "setup.destination.label.refused.invalid",
  taken: "setup.destination.label.refused.taken",
} as const satisfies Record<LabelRefusal, keyof SetupWords>;

const TEST_ID = "setup-publishing";
const QUIET = "block text-(length:--t-sm) text-base-content/70";

export function PublishingCard(p: {
  siteDomain: string | null;
  cnameTarget: string;
  label: string;
  onLabel: (label: string) => void;
  /** The step's heading and line, at the head of the first column. */
  head: React.ReactNode;
  /** The site's publish time as the reader's clock writes it; `null` where unread. */
  publishTime: string | null;
  /** What the founder's last check said of the host; `undefined` is "not asked". */
  connection?: HostnameState;
  /** Whether the step is saved: the name is then drawn as plain text, as a later edit would not be stored. */
  saved: boolean;
  /** Saves the step before the record is mailed. */
  prepare: () => Promise<boolean>;
  words: SetupWords;
}): React.JSX.Element {
  const w = p.words;
  const labelId = useId();
  const [refusal, setRefusal] = useState<LabelRefusal | null>(null);
  /** Which availability question is current: a founder types faster than
   *  a round trip answers, and an older answer must not refuse a newer
   *  label. */
  const asked = useRef(0);

  // The record's name moves with the address and the label, so it is
  // composed here; the target is the deployment's binding.
  const dns = dnsRecordFor({ siteDomain: p.siteDomain, cnameTarget: p.cnameTarget, label: p.label });

  async function draftLabel(next: string): Promise<void> {
    p.onLabel(next);
    const shape = checkLabel(next);
    if (!shape.ok) {
      setRefusal(shape.because);
      return;
    }
    setRefusal(null);
    asked.current += 1;
    const mine = asked.current;
    // A check that does not complete refuses nothing: the save asks the
    // same question against the canonical domain and decides.
    let answer: LabelRefusal | null = null;
    try {
      answer = (await checkSubdomainLabel({ label: next, domain: p.siteDomain })).refusal;
    } catch {
      answer = null;
    }
    if (mine === asked.current) setRefusal(answer);
  }

  // The record names `<label>.<domain>`, so a blank label draws the record with no name yet.
  const record = "pending" in dns ? null : dns;

  return (
    <section className="grid min-w-0 gap-6 lg:grid-cols-2 lg:items-start" data-testid={TEST_ID}>
      <div className="grid min-w-0 gap-6">
        {p.head}
        {record === null ? (
          "pending" in dns ? <DnsPendingLine dns={dns} words={w} /> : null
        ) : (
          <DnsCard
            record={record}
            words={w}
            {...(p.connection === undefined ? {} : { state: p.connection })}
            prepare={p.prepare}
            name={p.saved ? null : (
              <span className="grid min-w-0 grow gap-1" data-testid="setup-destination-label">
                <input
                  id={labelId}
                  type="text"
                  name="label"
                  aria-label={w["setup.destination.label.label"]}
                  className={`input num input-sm h-11 w-full ${refusal === null ? "" : "input-error"}`}
                  value={p.label}
                  aria-invalid={refusal !== null}
                  onChange={(event) => {
                    void draftLabel(event.target.value);
                  }}
                />
                {refusal === null ? null : (
                  <span role="alert" className="text-(length:--t-sm) text-error">
                    {w[LABEL_REFUSAL_COPY[refusal]]}
                  </span>
                )}
              </span>
            )}
          />
        )}
      </div>

      <WeekCard time={p.publishTime} words={w} />
    </section>
  );
}

/** REQ-028 c2: one written line where the record will sit until the site
 *  address is known — never a blank. */
function DnsPendingLine(p: { dns: DnsPending; words: SetupWords }): React.JSX.Element {
  const w = p.words;
  return (
    <p className={QUIET} data-testid="setup-dns-pending">
      {w[p.dns.copy]}
    </p>
  );
}
