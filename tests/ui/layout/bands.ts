/** The lower bound of each of ADR-093's three bands, in CSS px, as `design/tokens.md` §2b states the breakpoints. */
export const BAND_MIN: Record<"compact" | "medium" | "wide", number> = {
  // ADR-093 decision 2: "the product therefore commits to 320 CSS px and
  // above" — the supported floor. Not a `--breakpoint-*` token: decision 1
  // only mints tokens for the two boundaries between bands.
  compact: 320,
  // `design/tokens.md` §2b `--breakpoint-lg` (1024px): "The sidebar
  // returns" — the structural fact ADR-093 decision 1's table uses to place
  // the compact|medium boundary.
  medium: 1024,
  // `design/tokens.md` §2b `--breakpoint-xl` (1280px): "The day panel sits
  // beside the grid" — the structural fact ADR-093 decision 1's table uses
  // to place the medium|wide boundary.
  wide: 1280,
};
