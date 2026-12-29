// SPEC §6 — the thin market's choice: two or three broader categories and a field for the founder's
// own words. Any one of them measures the market again now.
//
// The server writes every word (the heading, the field's label, the button)
// and the suggestions; this component only sends the press and states the
// answer. A started pass revalidates the app, so the shell's panel takes over
// with the pass's steps; a refused one keeps the choice and says why.
"use client";

import type React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { RefreshCw } from "lucide-react";
import { remeasureAction } from "./remeasure-actions";
import { useWritable } from "./writable";
import { REMEASURE_CATEGORY_FIELD, REMEASURE_INITIAL } from "./remeasure-shared";

export function CategoryChoice(p: {
  suggestions: readonly string[];
  words: { suggested: string; own: string; submit: string };
}): React.JSX.Element | null {
  const [state, formAction, pending] = useActionState(remeasureAction, REMEASURE_INITIAL);
  if (!useWritable()) return null;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="category-choice">
      {p.suggestions.length === 0 ? null : (
        <form action={formAction} className="flex min-w-0 flex-col gap-2">
          <span className="text-sm font-semibold">{p.words.suggested}</span>
          <div className="flex min-w-0 flex-wrap gap-2">
            {p.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="submit"
                name={REMEASURE_CATEGORY_FIELD}
                value={suggestion}
                className="btn btn-soft rounded-full btn-sm h-auto min-h-11 max-w-full wrap-anywhere lg:min-h-8"
                disabled={pending}
                data-testid="category-suggestion"
              >
                <PressedMark value={suggestion} />
                {suggestion}
              </button>
            ))}
          </div>
        </form>
      )}
      <form action={formAction} className="flex min-w-0 flex-col gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm">{p.words.own}</span>
          {/* Its own text colour: inside an alert it would take the alert's, which is unreadable on the field's base in dark. */}
          <input className="input input-sm h-11 w-full text-base-content lg:h-(--size)" name={REMEASURE_CATEGORY_FIELD} required disabled={pending} />
        </label>
        <button type="submit" className="btn btn-soft btn-primary btn-sm min-h-11 self-start lg:min-h-auto" disabled={pending}>
          {pending ? (
            <span className="loading loading-spinner loading-xs" aria-hidden />
          ) : (
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden />
          )}
          {p.words.submit}
        </button>
      </form>
      {state.answer === "refused" || state.answer === "saved" ? (
        <p role={state.answer === "saved" ? "status" : "alert"} className={`text-xs wrap-anywhere ${state.answer === "saved" ? "" : "text-error"}`} data-testid={`category-choice-${state.answer}`}>
          {state.line}
        </p>
      ) : null}
    </div>
  );
}

/** The spinner inside the one suggestion that was pressed. The form's own status says which value
 * is being sent; every chip is disabled by the action's pending state, and only the pressed one
 * spins. */
function PressedMark(p: { value: string }): React.JSX.Element | null {
  const status = useFormStatus();
  if (!status.pending || status.data?.get(REMEASURE_CATEGORY_FIELD) !== p.value) return null;
  return <span className="loading loading-spinner loading-xs" aria-hidden />;
}
