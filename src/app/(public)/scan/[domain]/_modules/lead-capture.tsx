// SPEC §2 · §8 (issue 787) — the free page card's one control.
//
// An email address and nothing else (REQ-010 c1), posted with the report's
// scan to `POST /api/lead`. The route answers with a copy key, whose line,
// written on the server, is the one shown back: accepted, an address that
// is not one, or a store that could not take it. The page itself is written and mailed by the
// `lead/nurture` tick — nothing here waits for it.
//
// daisyUI in the route: `input`, `btn` (soft: the price card's Start is the first screen's solid one), `alert`.
"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { CircleAlert, CircleCheck, Mail } from "lucide-react";
import type { LeadResponse } from "@/app/api/lead/route";
import type { LeadWords } from "../_address/words";

type Message = LeadResponse["message"];
type Step = { kind: "idle" } | { kind: "sending" } | { kind: "answered"; ok: boolean; message: Message };

async function post(scanId: string, email: string): Promise<{ ok: boolean; message: Message }> {
  try {
    const response = await fetch("/api/lead", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scanId, email }),
    });
    return (await response.json()) as LeadResponse;
  } catch {
    return { ok: false, message: "lead.unavailable" };
  }
}

const subscribeNever = () => () => {};

export function LeadCapture(p: { scanId: string; heading: string; consent: string; words: LeadWords }): React.JSX.Element {
  const w = p.words;
  const said = (message: Message): string => w.answer[message] ?? w.unavailable;
  const [email, setEmail] = useState("");
  // A form sent before its handler runs would put the address in the page's own URL.
  const ready = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [step, setStep] = useState<Step>({ kind: "idle" });

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setStep({ kind: "sending" });
    const answer = await post(p.scanId, email);
    setStep({ kind: "answered", ...answer });
  }

  if (step.kind === "answered" && step.ok) {
    return (
      <div role="status" className="alert alert-success alert-soft" data-testid="lead-accepted" data-lead-sent>
        <CircleCheck size={20} strokeWidth={1.75} aria-hidden />
        <span>{said(step.message)}</span>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => void onSubmit(event)} data-testid="lead-form">
      <h3 className="font-bold">{p.heading}</h3>
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-sm">{w.label}</span>
        <input
          id="lead-email"
          className="input w-full"
          type="email"
          name="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder={w.placeholder}
        />
      </label>
      <button type="submit" className="btn btn-soft btn-primary" disabled={!ready || step.kind === "sending"} aria-busy={step.kind === "sending" || undefined}>
        {step.kind === "sending" ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <Mail size={16} strokeWidth={1.75} aria-hidden />}
        {w.submit}
      </button>
      {/* The answer sits beside the button that asked, never below the consent line. */}
      {step.kind === "answered" ? (
        <div role="alert" className="alert alert-error alert-soft" data-testid="lead-refused">
          <CircleAlert size={20} strokeWidth={1.75} aria-hidden />
          <span>{said(step.message)}</span>
        </div>
      ) : null}
      <p className="text-base-content/70 text-xs">{p.consent}</p>
    </form>
  );
}
