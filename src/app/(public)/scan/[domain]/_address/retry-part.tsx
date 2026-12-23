// SPEC §2, issue 715 — the "Retry this part" control, on the card whose
// part a ceiling cut off.
//
// SPEC §2: "measured cards still render with 'Retry this part'". The owner's
// ruling of 2026-09-22 says what pressing it does — it "re-runs only that
// part inside the same budget" — and SPEC §1 Every control acts says what it
// may not do: be drawn and do nothing. This is that control.
//
// It posts the part to `POST /api/report/{domain}/retry` and then follows
// the re-measurement on the report itself, with the same named stages the
// scanning screen draws and the same ending event that asks the server to
// resolve the address again — so the fuller report replaces this one
// without a reload. That is exactly what `correction.tsx` beside it already
// does for the other re-measurement this screen can start, and it is the
// same component (`ScanProgress`) doing it, not a second copy.
//
// Every refusal the route answers is a handle, turned into a line by `words.ts`. No
// refusal sentence names a figure: the 12¢ cap and what is left of it are
// the scan module's, and a number restated here could drift from it.
//
// daisyUI in the route (DESIGN rule 1): `btn`, `alert`. The screen's one
// solid primary is the offer's Start, so this is an outline button.
"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { PressRefused } from "@/app/(public)/_landing/ScanForm";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { RetryPart, RetryRefusal } from "@/lib/scan/retry";
import type { RetryPartResponse } from "@/app/api/report/[domain]/retry/route";
import { ScanProgress } from "./progress";
import type { PressRefusal } from "./refusal";
import type { RetryPartWords } from "./words";

type Step =
  | { kind: "idle"; refused: RetryRefusal | PressRefusal | null }
  | { kind: "sending" }
  | { kind: "running"; scanId: string };

/** What a press came back with: the retry's own scan id, or the line to
 *  show. A network failure and a body that is not this route's shape both
 *  land on the same line — nothing was spent either way. */
async function submit(domain: CanonicalDomain, part: RetryPart): Promise<{ scanId: string } | { refused: RetryRefusal | PressRefusal }> {
  try {
    const response = await fetch(`/api/report/${domain}/retry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ part }),
    });
    const body = (await response.json()) as RetryPartResponse;
    if (body.ok) return { scanId: body.scanId };
    if ("limit" in body) return { refused: body.limit };
    if ("refused" in body) return { refused: body.refused };
  } catch {
    // A network failure, or a body that is not the route's own shape.
  }
  return { refused: "scanning_unavailable" };
}

export function RetryPartControl(p: {
  domain: CanonicalDomain;
  part: RetryPart;
  words: RetryPartWords;
}): React.JSX.Element {
  const [step, setStep] = useState<Step>({ kind: "idle", refused: null });

  if (step.kind === "running") {
    return (
      <div className="text-base-content flex flex-col gap-2 text-sm" data-testid={`retry-${p.part}-running`}>
        <ScanProgress domain={p.domain} scanId={step.scanId} running={p.words.running} failed={p.words.failed} words={p.words.progress} />
      </div>
    );
  }

  const onClick = async (): Promise<void> => {
    setStep({ kind: "sending" });
    const answer = await submit(p.domain, p.part);
    setStep("scanId" in answer ? { kind: "running", scanId: answer.scanId } : { kind: "idle", refused: answer.refused });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="card-actions">
        <button
          type="button"
          className="btn btn-soft btn-primary btn-sm"
          disabled={step.kind === "sending"}
          data-testid={`retry-${p.part}`}
          onClick={() => void onClick()}
        >
          {step.kind === "sending" ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
          {p.words.label}
        </button>
      </div>
      {step.kind !== "idle" || step.refused === null ? null : typeof step.refused === "object" ? (
        <PressRefused words={p.words.press} refused={step.refused} testId={`retry-${p.part}-refused`} />
      ) : (
        <div role="alert" className="alert alert-warning text-sm">
          <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
          <span>{p.words.refused[step.refused]}</span>
        </div>
      )}
    </div>
  );
}
