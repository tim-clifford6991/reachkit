// BUILD §3, REQ-001 c1 — the landing's one field and one control.
// src/app/(public)/_landing/ScanForm.tsx
//
// Extracted from `page.tsx` by issue #266, unchanged in behaviour. The page
// became a Server Component so the hero's specimen can be the report's own
// component over the reserved fixture (the owner's 2026-09-02 ruling: "an
// enticing image/component giving them an immediate feel for what the app is
// and looks like"), and a Server Component cannot carry `onSubmit`. So the
// interactive half moved here whole: the same single file carrying both the
// no-JavaScript and the JavaScript path, and the same one named field.
//
// **REQ-001 c1 is untouched by the move and by #266's composition**: this is
// the only text input and the only submit control in the document, and the
// sections the page adds around it are prose, links and one component — no
// second field, no selector, no toggle.
//
// **Its sentences arrive written** (#988). The keys moved to
// `./scan-form-words.ts`, which only Server Components import: a `copy()`
// call here put the whole merged copy registry — 39 kB — into every visitor's
// first download. Nothing about the field, the five refusal lines or either
// submission path changed with them.
"use client";

import { useId, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CircleAlert } from "lucide-react";
import { fill, fillWait } from "@/lib/presentation/copy/fill";
import { SCAN_LOOK } from "./sections";
import type { ScanFormWords } from "./scan-form-words";
import type { DomainProblem } from "@/lib/scan/domain";
import type { StartScanResponse } from "@/app/api/scan/route";
import type { PressRefusal, PressRefusalWords } from "@/app/(public)/scan/[domain]/_address/refusal";

export type LandingSearchParams = { problem?: string; value?: string };

function isDomainProblem(
  value: string | undefined,
  problem: ScanFormWords["problem"]
): value is DomainProblem {
  return value !== undefined && Object.prototype.hasOwnProperty.call(problem, value);
}

type ScanFormProps = {
  /** The refused value and its problem, from a per-request page. */
  initial?: LandingSearchParams;
  /** Every sentence the form says, resolved by the Server Component that
   *  renders it — `scanFormWords()` in `./scan-form-words.ts`, which also
   *  carries the one word a caller may replace (S8's "Scan it"). */
  words: ScanFormWords;
  /** The landing's hero: a 56px field and button, the button outlined. */
  hero?: boolean;
  /** A head card's field: soft, so the close's button stays the screen's one solid one. */
  soft?: boolean;
  /** The button under the field, for a submit label that carries an address. */
  stacked?: boolean;
};

/** The landing's form, prefilled from `?problem=&value=` in the browser, so
 *  the static page reads no request. Render it under a `Suspense` whose
 *  fallback is the empty `ScanForm`. */
export function ScanFormFromQuery(props: Omit<ScanFormProps, "initial">): React.JSX.Element {
  const query = useSearchParams();
  return <ScanForm {...props} initial={{ problem: query.get("problem") ?? undefined, value: query.get("value") ?? undefined }} />;
}

export function ScanForm(props: ScanFormProps): React.JSX.Element {
  const hero = props.hero === true;
  const stacked = props.stacked === true;
  const initial = props.initial ?? {};
  const initialProblem = isDomainProblem(initial.problem, props.words.problem)
    ? initial.problem
    : undefined;

  const [value, setValue] = useState(initial.value ?? "");
  const [problem, setProblem] = useState<DomainProblem | undefined>(initialProblem);
  const [submitting, setSubmitting] = useState(false);
  const [refused, setRefused] = useState<PressRefusal | undefined>(undefined);
  const problemId = useId();
  const fieldId = useId();

  // `## Steps` step 4: with JavaScript, post JSON and navigate to
  // `location` on `ok: true`; on `ok: false`, re-render in place with the
  // value intact and the problem's written line. `preventDefault()` is
  // what keeps the browser from also doing its own native submission —
  // without it (no client runtime at all), this handler never runs and
  // the plain `<form>` below carries the no-JS path instead (Step 5).
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitting(true);
    setRefused(undefined);
    setProblem(undefined);
    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The outreach link's channel tag rides in the URL only, never in a cookie or storage; the route keeps allow-listed tags.
        body: JSON.stringify({ value, ref: new URLSearchParams(window.location.search).get("ref") }),
      });
      const body = (await response.json()) as StartScanResponse;
      // The press said why it refused, so the line stays here rather than a page that asks again.
      if (body.ok && body.refused !== undefined) {
        setRefused(body.refused);
        return;
      }
      if (body.ok) {
        window.location.assign(body.location);
        return;
      }
      setProblem(body.problem);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form action="/api/scan" method="post" onSubmit={(event) => void handleSubmit(event)} className="flex w-full flex-col gap-2">
      <label htmlFor={fieldId} className={hero ? "text-base font-bold" : "text-sm font-semibold"}>
        {props.words.fieldLabel}
      </label>
      {/* One control: the field and its button joined into one pill, unless the label is too long to sit beside it. */}
      <div className={stacked ? "flex flex-col gap-2" : "join w-full"}>
        <input
          id={fieldId}
          type="text"
          name="value"
          placeholder={props.words.placeholder}
          className={`input ${stacked ? "rounded-full" : "join-item rounded-s-full"} ${hero ? "input-lg max-md:placeholder:text-base" : "h-12"} ${problem ? "input-error" : ""} w-full min-w-0 ${stacked ? "" : "flex-1"} placeholder:font-mono`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={problem !== undefined}
          aria-describedby={problem ? problemId : undefined}
        />
        <button type="submit" className={`${hero ? SCAN_LOOK : "btn btn-primary"} ${stacked ? "h-auto min-h-12 rounded-3xl py-2 wrap-anywhere whitespace-normal" : `join-item rounded-e-full ${hero ? "btn-lg" : "h-12"}`} ${props.soft === true ? "btn-soft" : ""}`} disabled={submitting} aria-busy={submitting || undefined}>
          {props.words.submit}
          <ArrowRight aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
        </button>
      </div>
      {problem ? (
        <p id={problemId} className="text-sm text-error">
          {props.words.problem[problem]}
        </p>
      ) : null}
      {refused === undefined ? null : <PressRefused words={props.words.press} refused={refused} />}
    </form>
  );
}

/** A refused press's line under its button, with its wait, filled from the server's unfilled sentences. */
export function PressRefused(p: { words: PressRefusalWords; refused: PressRefusal; testId?: string }): React.JSX.Element {
  const wait = "retryAfterSeconds" in p.refused ? fillWait(p.words.wait, p.refused.retryAfterSeconds) : "";
  return (
    <div role="alert" className={`alert mt-2 basis-full text-sm ${p.refused.reason === "cooldown" ? "alert-warning" : ""}`} data-testid={p.testId}>
      <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
      <span>{fill(p.words.refused[p.refused.reason], { wait })}</span>
    </div>
  );
}
