// One question a screen: its field, its button and what was wrong, as a plain form post that works before any script has loaded.
"use client";

import type React from "react";
import { useActionState, useId } from "react";
import { StartButton } from "../scan/[domain]/_modules/offer-bar";
import type { Asked } from "./actions";

/** An address is never corrected as if it were a sentence. */
const AS_TYPED = { autoCapitalize: "none", spellCheck: false } as const;

export function OneField(p: {
  action: (state: Asked, form: FormData) => Promise<Asked>;
  label: string;
  /** The question is the screen's own heading. */
  heading?: boolean;
  button: string;
  field: { name: string; value?: string; placeholder?: string; type?: "email" | "text"; inputMode?: "url" | "email"; autoComplete?: string; maxLength: number; rows?: number };
  hidden?: Readonly<Record<string, string>>;
}): React.JSX.Element {
  const [said, run] = useActionState(p.action, {});
  const id = useId();
  const { rows, value, ...field } = p.field;
  const wrong = said.problem !== undefined;
  const shared = { ...field, id, defaultValue: said.typed ?? value, "aria-invalid": wrong || undefined, "aria-describedby": wrong ? `${id}-wrong` : undefined };
  return (
    <form action={run} noValidate className="flex min-w-0 flex-col gap-3">
      {Object.entries(p.hidden ?? {}).map(([name, held]) => <input key={name} type="hidden" name={name} value={held} />)}
      {p.heading ? <h1 className="text-3xl font-bold text-balance"><label htmlFor={id} className="block">{p.label}</label></h1> : <label htmlFor={id} className="font-semibold">{p.label}</label>}
      {/* Drawn fresh for each answer, so what was typed stays in the field. */}
      {rows === undefined ? (
        <input key={said.typed} {...shared} {...AS_TYPED} className={`input input-lg w-full ${wrong ? "input-error" : ""}`} />
      ) : (
        <textarea key={said.typed} {...shared} rows={rows} className={`textarea w-full text-base ${wrong ? "textarea-error" : ""}`} />
      )}
      {wrong ? <p id={`${id}-wrong`} role="alert" className="text-error text-sm">{said.problem}</p> : null}
      <StartButton label={p.button} className="btn-lg" submit />
    </form>
  );
}
