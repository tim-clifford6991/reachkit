// BUILD §2.5 — the band words.
// The band and severity words.
import type { CopyPartition } from "../registry.ts";

export const BANDS_COPY = Object.freeze({
  // How well a search fits the site's own size, as the page-ready mail says it.
  "band.winnability.winnable": "Good",
  "band.winnability.reach": "A stretch",
  // Unhyphenated: "Not yet" is the rendered term; the hyphenated
  // 'not-yet' is the internal handle and never renders.
  "band.winnability.notYet": "Not yet",
  "band.winnability.unmeasured": "Not measured",

  // The three severity words.
  "severity.low": "Minor",
  "severity.mid": "Worth fixing",
  "severity.high": "Critical",

  "band.score.invisible": "Invisible",
  "band.score.hard-to-find": "Hard to find",
  "band.score.findable": "Findable",
  "band.score.dominant": "Dominant",
}) satisfies CopyPartition;
