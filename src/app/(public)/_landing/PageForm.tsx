// The free page's field on the website: the website is stored at the press and the email address is asked next. A plain form post, so it works before any script has loaded.
"use client";

import type React from "react";
import { useActionState, useId } from "react";
import { askForPage } from "./actions";
import { Pill } from "./Pill";

export function PageForm(p: { words: { fieldLabel: string; placeholder: string; submit: string }; hero?: boolean; value?: string; problem?: string }): React.JSX.Element {
  const [said, run, busy] = useActionState(askForPage, { problem: p.problem, typed: p.value });
  const id = useId();
  const wrong = said.problem !== undefined;
  return (
    <form action={run} noValidate className="flex w-full flex-col gap-2">
      <label htmlFor={id} className={p.hero ? "text-base font-bold" : "text-sm font-semibold"}>
        {p.words.fieldLabel}
      </label>
      {/* Drawn fresh for each answer, so what was typed stays in the field. */}
      <Pill
        key={said.typed}
        hero={p.hero}
        submit={p.words.submit}
        busy={busy}
        wrong={wrong}
        field={{ id, name: "website", placeholder: p.words.placeholder, defaultValue: said.typed, inputMode: "url", autoComplete: "url", autoCapitalize: "none", spellCheck: false, maxLength: 300, "aria-describedby": wrong ? `${id}-wrong` : undefined }}
      />
      {wrong ? (
        <p id={`${id}-wrong`} role="alert" className="text-error text-sm">
          {said.problem}
        </p>
      ) : null}
    </form>
  );
}
