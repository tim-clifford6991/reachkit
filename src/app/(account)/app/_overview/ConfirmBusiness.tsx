// *Yes, That's Right*: the card goes with the screen the answer redraws, so the toast says it was saved and focus moves to the heading.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { say } from "@/app/_toast/say";
import { useWritable } from "../_shell/writable";
import { confirmBusiness } from "./business-actions";
import type { ConfirmWords } from "./words";

export function ConfirmBusiness(p: { adoptedAt: string; words: ConfirmWords }): React.JSX.Element | null {
  const [refused, setRefused] = useState(false);
  const [pending, start] = useTransition();
  if (!useWritable()) return null;
  const press = (): void =>
    start(async () => {
      const saved = await confirmBusiness(p.adoptedAt).catch(() => false);
      setRefused(!saved);
      if (!saved) return;
      say(p.words["overview.business.confirmed"], "ok");
      const heading = document.querySelector<HTMLElement>("main h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
    });
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 pt-1">
      <button type="button" className="btn btn-soft btn-primary min-h-11 max-sm:w-full" onClick={press} disabled={pending} data-testid="business-check-confirm">
        {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : null}
        {p.words["overview.business.confirm"]}
      </button>
      {refused ? (
        <p role="alert" className="min-w-0 text-sm text-error wrap-anywhere" data-testid="business-check-refused">
          {p.words["settings.answer.could-not-ask"]}
        </p>
      ) : null}
    </div>
  );
}
