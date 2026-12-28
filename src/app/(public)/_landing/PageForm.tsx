// The free page's field on the website: the website is stored at the press and the email address is asked next. A plain form post, so it works before any script has loaded.
"use client";

import type React from "react";
import { useActionState, useId } from "react";
import { ArrowRight } from "lucide-react";
import { askForPage } from "./actions";
import { SCAN_LOOK } from "./sections";

/** The same limit as the free page's own first step. */
const FIELD = { name: "website", type: "text", inputMode: "url", autoComplete: "url", autoCapitalize: "none", spellCheck: false, maxLength: 300 } as const;

export function PageForm(p: {
  words: { fieldLabel: string; placeholder: string; submit: string };
  hero?: boolean;
  value?: string;
  problem?: string;
  /** The free tool this field closes, counted in place of the address's `?ref=`. */
  tool?: string;
}): React.JSX.Element {
  const [said, run, busy] = useActionState(askForPage, { problem: p.problem, typed: p.value });
  const id = useId();
  const wrong = said.problem !== undefined;
  return (
    <form action={run} noValidate className="@container flex w-full flex-col gap-2">
      {p.tool === undefined ? null : <input type="hidden" name="ref" value={p.tool} />}
      <label htmlFor={id} className={p.hero ? "text-base font-bold" : "text-sm font-semibold"}>
        {p.words.fieldLabel}
      </label>
      {/* One pill where there is room; in a phone or a narrow card the button goes under the field, so a website fits in it. */}
      <div className="flex w-full flex-col gap-2 @sm:flex-row @sm:gap-0">
        {/* Drawn fresh for each answer, so what was typed stays in the field. */}
        <input
          key={said.typed}
          id={id}
          {...FIELD}
          defaultValue={said.typed}
          placeholder={p.words.placeholder}
          className={`input rounded-full @sm:rounded-e-none @sm:border-e-0 ${p.hero ? "input-lg text-base" : "h-12"} ${wrong ? "input-error" : ""} w-full min-w-0 @sm:flex-1 placeholder:font-mono`}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
        />
        <button type="submit" className={`${SCAN_LOOK} rounded-full @sm:rounded-s-none ${p.hero ? "btn-lg" : "h-12"}`} disabled={busy} aria-busy={busy || undefined}>
          {p.words.submit}
          <ArrowRight aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
        </button>
      </div>
      {wrong ? (
        <p id={`${id}-wrong`} role="alert" className="text-error text-sm">
          {said.problem}
        </p>
      ) : null}
    </form>
  );
}
