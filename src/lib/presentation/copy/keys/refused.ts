// A refused visit to /scan/{domain}: one heading and one line per reason, mapped with `satisfies` in `_address/refusal.ts`. Its own partition, as `report.ts` is over the file cap.
import type { CopyPartition } from "../registry.ts";

export const REFUSED_COPY = Object.freeze({
  // The line carries the wait; the heading says what happened, never when (owner, 2026-09-21).
  "notice.refused.network-limit": "Your network has used this hour’s free scans. Scan again in {wait}.",
  "notice.refused.day-limit": "Today’s free scans are all used. Scan again in {wait}.",
  // The domain bound is not about the visitor’s network, so it never borrows a "your network" sentence.
  "notice.refused.network-day-limit": "Your network has used today’s free scans. Scan again in {wait}.",
  "notice.refused.domain-day-limit": "This site has had today’s free scans. Scan again in {wait}.",
  "notice.refused.scan-running": "A scan from your network is still running. Try again in about {wait}.",
  // ReachKit's own switch: nobody can say when we start again, so it names no wait (ADR-011).
  "notice.refused.stopped": "Free scans are paused for now. Every report stays open to read.",
  // The report could not be read: no time is promised, because nothing on this path knows when the database answers again.
  // A failed scan of this site holds the next one for a while; the line says so with the real wait, so a press never reads as failing itself.
  "notice.refused.cooldown": "The last scan of this site didn’t finish. Scan again in {wait}.",
  "notice.refused.unavailable": "We can’t show this report right now, on our side. Try again a little later.",
  "notice.refused.no-public-report": "There’s no free report for this site. See what one looks like instead.",
  "quiet.refused.head.network-limit": "Too Many Scans From Your Network",
  "quiet.refused.head.network-day-limit": "No Free Scans Left Today",
  "quiet.refused.head.domain-day-limit": "No More Scans of This Site Today",
  "quiet.refused.head.scan-running": "A Scan Is Already Running",
  "quiet.refused.head.stopped": "Free Scanning Is Paused",
  "quiet.refused.head.unavailable": "This Report Is Unavailable Right Now",
  "quiet.refused.head.no-public-report": "No Public Report Here",
}) satisfies CopyPartition;
