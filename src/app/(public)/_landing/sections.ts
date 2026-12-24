// The landing's section anchors, in a module with no `"use client"` (issue
// 1510). A constant a server component reads from a client module reaches
// it as a client reference — a function that throws — so the header's two
// links once rendered `href="/#function(){throw Error(…"`. Server and client
// files alike import them from here.

/** The hero section's own id — the anchor every CTA on the landing names. */
export const FIELD_SECTION_ID = "landing-field";

/** The first chapter's and the offer card's anchors, so old links to `/#how` and `/#weekly` still land. */
export const HOW_SECTION_ID = "how";
export const PRICE_SECTION_ID = "weekly";
/** Every section heading on the landing is one size (A.0.4 of the v37 board). */
export const SECTION_HEADING = "text-3xl lg:text-4xl tracking-tight";
/** The logo band is drawn from this many slides, its route reads this many, and a list slower than `wait` ms leaves the label alone. */
export const LOGO_BAND = { from: 8, read: 24, wait: 5000 } as const;
/** Every way to the free scan: outlined on the pale accent, so Start stays the one solid button. */
export const SCAN_LOOK = "btn btn-outline btn-primary border-2 border-primary bg-(--accent-bg) font-bold hover:bg-primary focus-visible:bg-primary active:bg-primary";
/** The same look on the brand purple, where the accent cannot be read. */
export const SCAN_LOOK_ON_BRAND = "btn btn-outline border-2 border-white bg-white/10 font-bold text-white hover:bg-white hover:text-(--brand) focus-visible:bg-white focus-visible:text-(--brand) focus-visible:outline-white! active:bg-white active:text-(--brand)";
