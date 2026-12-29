"use client";
// The offer card's live parts; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, Clock4 } from "lucide-react";
import { LAST_HOURS_MS } from "@/lib/config/constants";
import { Clock, useSecond, type ClockUnits } from "../../../_chrome/launch-leaf";

/** The clock's chips. */
const CARD_CHIP = "bg-base-200 rounded-box py-2 text-center text-xl font-bold max-sm:text-lg";

/** Start: busy while its checkout opens, at its label's width. */
export function StartButton(p: { label: string; className: string; submit: boolean; arrow?: boolean }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button data-ask type={p.submit ? "submit" : "button"} className={`btn btn-primary btn-block relative ${p.className}`} disabled={pending} aria-busy={pending || undefined}>
      {/* Transparent, not invisible: the label stays the button's name while it is busy. */}
      <span className={pending ? "opacity-0" : undefined}>{p.label}</span>
      {p.arrow && <ArrowRight aria-hidden size={20} strokeWidth={1.75} className={`shrink-0 ${pending ? "opacity-0" : ""}`} />}
      {pending && <span aria-hidden className="loading loading-spinner loading-xs absolute" />}
    </button>
  );
}

/** The card's deadline line and its clock; the last hours colour its icon. Dashes until mounted, the end date without script. */
export function Deadline(p: { builtAt: number; ends: number; words: { ends: string; timer: string; units: ClockUnits }; chip?: string }): React.JSX.Element {
  const second = useSecond();
  const last = p.ends - (second === null ? p.builtAt : second * 1000) <= LAST_HOURS_MS;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 font-semibold">
        <Clock4 size={16} strokeWidth={1.75} aria-hidden className={last ? "text-warning" : undefined} />
        {p.words.ends}
      </p>
      <span role="timer" className="sr-only noscript:not-sr-only">
        {p.words.timer}
      </span>
      <span className="noscript:hidden">
        <Clock ends={p.ends} second={second} units={p.words.units} chip={p.chip ?? CARD_CHIP} className="grid grid-cols-4 gap-2" />
      </span>
    </div>
  );
}
