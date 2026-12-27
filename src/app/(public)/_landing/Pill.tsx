// A website field and its button joined into one pill, or stacked where the label is too long to sit beside the field.
import type React from "react";
import { ArrowRight } from "lucide-react";
import { SCAN_LOOK } from "./sections";

export function Pill(p: { field: React.ComponentProps<"input">; submit: string; busy: boolean; wrong: boolean; hero?: boolean; stacked?: boolean }): React.JSX.Element {
  const { hero, stacked } = p;
  return (
    <div className={stacked ? "flex flex-col gap-2" : "join w-full"}>
      <input
        type="text"
        {...p.field}
        className={`input ${stacked ? "rounded-full" : "join-item rounded-s-full"} ${hero ? "input-lg text-base" : "h-12"} ${p.wrong ? "input-error" : ""} w-full min-w-0 ${stacked ? "" : "flex-1"} placeholder:font-mono`}
        aria-invalid={p.wrong}
      />
      <button type="submit" className={`${SCAN_LOOK} ${stacked ? "h-auto min-h-12 rounded-3xl py-2 wrap-anywhere whitespace-normal" : `join-item rounded-e-full ${hero ? "btn-lg" : "h-12"}`}`} disabled={p.busy} aria-busy={p.busy || undefined}>
        {p.submit}
        <ArrowRight aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
      </button>
    </div>
  );
}
