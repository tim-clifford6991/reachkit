// src/lib/config/constants/ui.ts — Overview's windows, the editor's intervals and the Web Vitals budget. Imports nothing.

// ── Overview — BUILD §4.5

/** The fixed trailing window of weeks every reader of the stored weekly scans reads, so they mean the same weeks. */
export const OVERVIEW_TRAILING_WEEKS = 12 as const;

/** The weeks a tile's line draws. */
export const TILE_WEEKS = 6 as const;

/** SPEC §6: the weeks AI answers are pooled over, on every screen and in the Monday
 *  mail: one week of twelve questions is too small a sample to read a direction from. */
export const ANSWER_RATE_WEEKS = 4 as const;

/** SPEC §4: Overview's Content tile states the pages published in this many
 *  recent weeks beside the total, and Plan's *Published* list counts the same
 *  weeks. */
export const CONTENT_RECENT_WEEKS = 4 as const;

/** SPEC §6 (D58): no mention rate is shown until this many weeks of the
 *  current prompt set exist. Before then the count and its sample stand in
 *  its place ("0 of 46 answers"). */
export const MENTION_RATE_MIN_WEEKS = 2 as const;

/** SPEC §7 (D59): a context pack drops a rival pricing fact read more than
 *  this many days ago. */
export const RIVAL_PRICE_MAX_AGE_D = 30 as const;

/** Up to two alerts; the remainder is stated as a count with where to see
 *  it, never as a third alert. */
export const OVERVIEW_ALERT_CAP = 2 as const;

// ── The draft editor's two intervals — BUILD §4.6
/** Autosave, in milliseconds: above ordinary inter-keystroke pauses and
 *  below the point at which a customer feels their work is at risk. A pause
 *  of this length issues one save; blur and leaving the view flush
 *  immediately, so the number bounds the pause and never the departure. */
export const AUTOSAVE_DEBOUNCE_MS = 1200 as const;

/** The live preview re-renders at most this often, in milliseconds, entirely
 *  client-side. A ceiling on re-render, never on the edit itself: the
 *  textarea is never debounced. */
export const PREVIEW_DEBOUNCE_MS = 100 as const;

// ── The Core Web Vitals budget
/**
 * The three ceilings the two surfaces a stranger meets are held to: the
 * landing page (`/`) and the free report (`/scan/{domain}`). Two are the
 * published "good" Core Web Vitals thresholds; the script weight is chosen.
 * Pinned here because a budget nobody can find is a budget nobody raises on
 * purpose.
 *
 * The unit is in each name, because a budget read in the wrong unit never fires:
 *   - `LCP_MS` — Largest Contentful Paint, milliseconds from navigation.
 *   - `CLS` — Cumulative Layout Shift, the unitless session-window score.
 *   - `LANDING_SCRIPT_KB` — the script bytes `/` transfers over the wire, in
 *     kilobytes of 1000. Only `/` carries it: it is the one surface a stranger
 *     loads cold, and the report's own weight is its data.
 *   - `APP_SCRIPT_KB`, `DRAFT_SCRIPT_KB` — the same weight for `/app` and a
 *     draft's read view, signed in: the measured weight plus a tenth.
 *   - `MAIN_CSS_KB` — the largest render-blocking stylesheet on `/` and
 *     `/app`, uncompressed, in kilobytes of 1000.
 *
 * `tests/ui/layout/vitals.test.ts` measures them in the layout sweep's
 * Chromium against the same built-and-served app.
 */
export const WEB_VITALS_BUDGET = Object.freeze({
  LCP_MS: 2500,
  CLS: 0.1,
  LANDING_SCRIPT_KB: 200,
  APP_SCRIPT_KB: 663,
  DRAFT_SCRIPT_KB: 608,
  MAIN_CSS_KB: 250,
} as const);

/** The share of page views whose real load times are reported to `/vitals`, and the most `web_vitals` events one server instance sends a UTC day: budget ≤ 100,000 a month, a tenth of PostHog's free allowance (owner, 2026-12-09). */
export const WEB_VITALS_SAMPLE = 1 as const;
export const WEB_VITALS_DAILY_CAP = 3_000 as const;

/** How deep the site's own place is stated beside a rival's. */
export const OWN_PLACE_DEPTH = 100;

/** The landing's count of sites scanned is drawn from this many. */
export const SCANNED_SHOWN_FROM = 100;
