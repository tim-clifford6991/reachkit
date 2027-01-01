// A refused visit to /scan/{domain}: one heading and one line per reason, mapped with `satisfies` in `_address/refusal.ts`. Its own partition, as `report.ts` is over the file cap.
import type { CopyPartition } from "../registry.ts";

export const REFUSED_COPY = Object.freeze({
  "notice.refused.unavailable": "We can’t show this report right now, on our side. Try again a little later.",
  "notice.refused.no-public-report": "There’s no free report for this site. See what one looks like instead.",
  "quiet.refused.head.unavailable": "This Report Is Unavailable Right Now",
  "quiet.refused.head.no-public-report": "No Public Report Here",
}) satisfies CopyPartition;
