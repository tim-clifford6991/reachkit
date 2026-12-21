"use client";
// A secondary call to action on the landing: it brings the hero's field into
// view with the cursor in it (SPEC §1, "Secondary CTAs scroll to the field").
// A `type="button"`, never a second submit. It is the closing band's own
// action and that band's one solid button — the one-solid rule is per
// section (`docs/DESIGN.md`, the calm layer, 2026-09-24).

import type React from "react";
import { ArrowRight } from "lucide-react";
import { FIELD_SECTION_ID } from "./sections";

/** Brings a section's field into view with the cursor in it, the hero's unless named; of two
 *  sections, the one on screen at this width. Shared by this button and the header's own CTA and banner link on the landing. */
export function focusField(id: string = FIELD_SECTION_ID, other: string = id): void {
  const section = [id, other].map((name) => document.getElementById(name)).find((el) => el !== null && el.getClientRects().length > 0);
  section?.scrollIntoView({ block: "start" });
  section?.querySelector("input")?.focus({ preventScroll: true });
}

/** `className` is the button's daisyUI look; each band names its own. */
export function FieldCta(p: { label: string; className: string; section?: string; other?: string }): React.JSX.Element {
  return (
    <button type="button" className={p.className} onClick={() => focusField(p.section, p.other)}>
      {p.label}
      <ArrowRight size={20} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
