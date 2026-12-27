"use client";
// A secondary call to action on the landing: it brings the hero's field into view with the cursor
// in it (SPEC §1, "Secondary CTAs scroll to the field"). A `type="button"`, never a second submit.
// It is the closing band's own action and that band's one solid button — the one-solid rule is per
// section (`docs/DESIGN.md`, the calm layer).

import type React from "react";
import { ArrowRight } from "lucide-react";
import { FIELD_SECTION_ID } from "./sections";

/** Brings a section's field into view with the cursor in it, the hero's unless named. Shared by this button and the header's own CTA and banner link on the landing. */
export function focusField(id: string = FIELD_SECTION_ID): void {
  const section = document.getElementById(id);
  section?.scrollIntoView({ block: "start" });
  section?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus({ preventScroll: true });
}

/** `className` is the button's daisyUI look; each band names its own. */
export function FieldCta(p: { label: string; className: string; section?: string }): React.JSX.Element {
  return (
    <button type="button" className={p.className} onClick={() => focusField(p.section)}>
      {p.label}
      <ArrowRight size={20} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
