// A form of the owner's free pages: what is asked, and in one line what kept a press from working.
"use client";

import type React from "react";
import { useActionState, useId } from "react";
import { PressButton } from "../test-customer/Press";
import type { Said } from "./actions";

/** An address is never corrected as if it were a sentence. */
const AS_TYPED = { inputMode: "url", autoCapitalize: "none", autoComplete: "off", spellCheck: false } as const;

export function AskForm(p: { action: (state: Said, form: FormData) => Promise<Said>; button: string; website?: string; pick?: { legend: string; choices: readonly string[] }; children?: React.ReactNode }): React.JSX.Element {
  const [said, run] = useActionState(p.action, {});
  const id = useId();
  const picked = p.pick?.choices.find((question) => question === said.typed) ?? p.pick?.choices[0];
  return (
    <form action={run} className="flex min-w-0 flex-col gap-4">
      {p.website === undefined ? null : (
        <label className="flex min-w-0 flex-col gap-1">
          <span className="font-semibold">{p.website}</span>
          {/* Drawn fresh for each answer, so what was typed stays in the field. */}
          <input key={said.typed} name="website" defaultValue={said.typed} required maxLength={300} {...AS_TYPED} aria-describedby={said.problem === undefined ? undefined : id} className="input min-h-11 w-full" />
        </label>
      )}
      {p.pick === undefined ? null : (
        // Drawn fresh for each answer, so the question picked stays picked.
        <fieldset key={picked} className="flex min-w-0 flex-col gap-1">
          <legend className="font-semibold">{p.pick.legend}</legend>
          {p.pick.choices.map((question) => (
            <label key={question} className="flex min-h-11 min-w-0 items-center gap-3">
              <input type="radio" name="question" value={question} defaultChecked={question === picked} className="radio radio-primary shrink-0" />
              <span className="min-w-0 wrap-anywhere">{question}</span>
            </label>
          ))}
        </fieldset>
      )}
      {p.children}
      {said.problem === undefined ? null : <p id={id} role="alert" className="text-error text-sm">{said.problem}</p>}
      <PressButton label={p.button} />
    </form>
  );
}
