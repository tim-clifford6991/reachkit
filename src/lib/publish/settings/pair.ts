// BUILD §9 · §4.7 — the governing pair, as pure functions. Apart from `settings.ts`, which reaches
// the database, so the publishable predicate stays a pure function. Every function is total and
// reads nothing.
import type { PublishingSettings } from "../types";

/** The pair as one string, so a mail key changes exactly where `samePair` would say the pair changed. */
export function pairKeyOf(p: PublishingSettings): string {
  return [p.vetoHours, p.publishTime, p.timezone ?? ""].join("|");
}

/** The same pair when all three members agree. Written out, not deep-compared, so a new
 * `PublishingSettings` member must be decided here rather than silently left out of the comparison. */
export function samePair(a: PublishingSettings, b: PublishingSettings): boolean {
  return (
    a.vetoHours === b.vetoHours &&
    a.publishTime === b.publishTime &&
    a.timezone === b.timezone
  );
}
