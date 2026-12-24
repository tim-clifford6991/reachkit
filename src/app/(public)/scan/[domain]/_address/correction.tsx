// SPEC §2 — the report header's category correction (#786)
//
// "Not your market?" opens one inline field for the market in the
// visitor's own words, posts it to `POST /api/report/{domain}/correct`,
// and follows the rerun on the report itself: the same named stages the
// scanning screen draws, and the same ending event that asks the server to
// resolve the address again, so the corrected report replaces this one
// without a reload.
//
// **One correction per report** (SPEC §2). Whether the control is drawn
// at all is the offer's to say, decided on the server against the visit's
// clock (`resolve.ts`); this component only renders it. A correction
// already under way when the page was served is followed by its scan id.
//
// Every refusal the route answers is a handle, turned into a line by `words.ts`. No
// refusal sentence names an attempt count or the offer's age bound: both
// are the market module's, and a figure restated here could drift from it.
//
// daisyUI in the route (DESIGN rule 1): `btn`, `fieldset`, `input`, `join`,
// `alert`. The screen's one solid primary is the offer's Start, so every
// control here is ghost or outline.
"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";
import { PressRefused } from "@/app/(public)/_landing/ScanForm";
import type { CorrectionState } from "@/lib/market/coherence/state";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { CorrectReportResponse, CorrectionRefusal } from "@/app/api/report/[domain]/correct/route";
import { ScanProgress } from "./progress";
import type { PressRefusal } from "./refusal";
import type { ShownCorrection } from "./state";
import type { CorrectionWords } from "./words";

type Step =
  | { kind: "closed" }
  | { kind: "open"; sending: boolean; refused: CorrectionRefusal | PressRefusal | null }
  /** `from` is the report's state when the rerun began: a retry starts on a report that already reads as failed. */
  | { kind: "running"; scanId: string; from: CorrectionState };

/** What a submission came back with: the rerun's id, or the line to show. */
async function submit(domain: CanonicalDomain, category: string): Promise<{ scanId: string } | { refused: CorrectionRefusal | PressRefusal }> {
  try {
    const response = await fetch(`/api/report/${domain}/correct`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category }),
    });
    const body = (await response.json()) as CorrectReportResponse;
    if (body.ok) return { scanId: body.scanId };
    if ("limit" in body) return { refused: body.limit };
    if ("refused" in body) return { refused: body.refused };
  } catch {
    // A network failure, or a body that is not the route's own shape.
  }
  return { refused: "scanning_unavailable" };
}

export function CategoryCorrection(p: {
  domain: CanonicalDomain;
  offer: ShownCorrection;
  /** The shown report's own correction state, as the last refresh read it. */
  state: CorrectionState;
  /** The report's notice already says the correction failed, so this control does not. */
  said: boolean;
  words: CorrectionWords;
}): React.JSX.Element | null {
  const w = p.words;
  const [held, setStep] = useState<Step>(p.offer.scanId === undefined ? { kind: "closed" } : { kind: "running", scanId: p.offer.scanId, from: p.state });
  const [category, setCategory] = useState("");
  const failed = p.state === "failed_once" || p.state === "exhausted";
  // The refreshed report carries this rerun's failure, so the report speaks for it from here.
  const step: Step = held.kind === "running" && failed && held.from !== p.state ? { kind: "closed" } : held;

  if (step.kind === "running") {
    return (
      <div className="text-base-content flex basis-full flex-col gap-2 text-sm" data-testid="correction-running">
        <ScanProgress domain={p.domain} scanId={step.scanId} running={w.running} failed={w.failed} words={w.progress} />
      </div>
    );
  }

  const ended = failed && !p.said ? <p role="status" className="basis-full text-sm">{w.ended}</p> : null;
  if (!p.offer.offered) return ended;

  if (step.kind === "closed") {
    return (
      <>
        {ended}
        <button
          type="button"
          className="btn btn-link h-auto min-h-11 px-0 text-sm font-semibold no-underline"
          aria-expanded={false}
          onClick={() => setStep({ kind: "open", sending: false, refused: null })}
        >
          {w.open}
        </button>
      </>
    );
  }

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = category.trim();
    if (trimmed.length === 0) return;
    setStep({ kind: "open", sending: true, refused: null });
    const answer = await submit(p.domain, trimmed);
    setStep("scanId" in answer ? { kind: "running", scanId: answer.scanId, from: p.state } : { kind: "open", sending: false, refused: answer.refused });
  };

  return (
    <form className="text-base-content basis-full" onSubmit={(event) => void onSubmit(event)} data-testid="correction-open">
      <fieldset className="fieldset" disabled={step.sending}>
        <legend className="fieldset-legend">{w.label}</legend>
        <div className="join w-full">
          <input
            className="input input-sm join-item min-w-0 flex-1"
            name="category"
            required
            autoFocus
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label={w.label}
          />
          <button type="submit" className="btn btn-soft btn-primary btn-sm join-item">
            {step.sending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
            {w.submit}
          </button>
        </div>
        <p className="label">{w.line}</p>
        <div>
          <button type="button" className="btn btn-ghost btn-xs text-xs" onClick={() => setStep({ kind: "closed" })}>
            {w.cancel}
          </button>
        </div>
      </fieldset>
      {step.refused === null ? null : typeof step.refused === "object" ? (
        <PressRefused words={w.press} refused={step.refused} testId="correction-refused" />
      ) : (
        <div role="alert" className="alert alert-warning text-sm">
          <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
          <span>{w.refused[step.refused]}</span>
        </div>
      )}
    </form>
  );
}
