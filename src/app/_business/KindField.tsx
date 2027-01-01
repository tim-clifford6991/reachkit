// SPEC §5 — the kind of a business with no website, asked at setup and changed in Your Business.
"use client";

import type React from "react";
import { useState } from "react";
import type { HOMEPAGE_KINDS } from "@/lib/market/homepage";
import type { Words } from "@/lib/presentation/copy/fill";

const KINDS = [
  ["local-service", "setup.business.kind.service"],
  ["shop", "setup.business.kind.shop"],
  ["hospitality", "setup.business.kind.hospitality"],
  ["professional-services", "setup.business.kind.professional"],
] as const satisfies readonly (readonly [(typeof HOMEPAGE_KINDS)[number], string])[];

export function KindField({ kind, labelClass, words: w, children, ...field }: {
  /** The kind held; absent before one is chosen. */
  kind?: string;
  labelClass: string;
  words: Words<"setup.business.kind" | (typeof KINDS)[number][1]>;
} & React.ComponentProps<"fieldset">): React.JSX.Element {
  const [chosen, setChosen] = useState(kind);
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" {...field}>
      <legend className={`${labelClass} mb-1.5`}>{w["setup.business.kind"]}</legend>
      {KINDS.map(([each, label]) => (
        <label key={each} className="flex min-h-11 min-w-0 items-center gap-3">
          {/* The choice is the default too: a refused save resets its form to the defaults. */}
          <input type="radio" name="kind" value={each} defaultChecked={each === chosen} onChange={() => setChosen(each)} className="radio radio-primary shrink-0" />
          <span className="min-w-0 wrap-anywhere">{w[label]}</span>
        </label>
      ))}
      {children}
    </fieldset>
  );
}
