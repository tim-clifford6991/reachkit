// BUILD §4.7 — a pending change is a computation, not a state: the difference between the declared
// answers on `sites` and the measured answers on the current scan. It cannot get stuck, nothing
// applies it, and it clears itself the moment a pass completes. Nothing is held while it lasts:
// every number on screen carries the date it was measured.
//
// Pure over its arguments: no clock is read here and no row.
import { DEFAULT_LOCALE } from "@/lib/locale/locales";
import { placeText, samePlace } from "@/lib/locale/place";
import type { ChangeKind, DeclaredAnswers, MeasuredAnswers } from "./declared";

/** One answer that differs, with the two values written out, so a surface
 *  can state both without re-reading either. */
export interface PendingChange {
  kind: ChangeKind;
  declared: string;
  measured: string;
}

/** How a rival set is written out for a surface to state. Order is the customer's own, and an empty
 * set is the empty string rather than a word: the sentence for it is the screen's. */
function rivalsAsStated(rivals: readonly string[]): string {
  return rivals.join(", ");
}

/**
 * One entry per answer where the declared and the measured differ.
 *
 * **A site with nothing measured yet has nothing pending.** `measured`
 * `null` is a site between setup and its first pass: there is no old answer
 * for the new one to differ from.
 */
export function pendingChanges(a: {
  declared: DeclaredAnswers;
  measured: MeasuredAnswers | null;
}): PendingChange[] {
  if (a.measured === null) return [];
  const changes: PendingChange[] = [];

  if (a.declared.domain !== a.measured.domain) {
    changes.push({
      kind: "domain",
      declared: a.declared.domain,
      measured: a.measured.domain,
    });
  }

  // A category that has never been named is not a change away from one.
  // `null` on either side means the product has no two answers to differ.
  if (
    a.declared.category !== null &&
    a.measured.category !== null &&
    a.declared.category !== a.measured.category
  ) {
    changes.push({
      kind: "category",
      declared: a.declared.category,
      measured: a.measured.category,
    });
  }

  // A country the pass itself read off the listing and stored is no change of the customer's.
  const { country, language } = a.declared, measuredIn = a.measured.country ?? DEFAULT_LOCALE.country;
  if (country !== undefined && country !== measuredIn && country !== a.measured.listingReads) {
    changes.push({ kind: "country", declared: country, measured: measuredIn });
  } else if (country === measuredIn && language !== undefined && a.measured.language !== undefined && language !== a.measured.language) {
    changes.push({ kind: "language", declared: language, measured: a.measured.language });
  }

  // Only the customer's own answer is a change; a place a pass read is that pass's.
  const { area } = a.declared;
  if (area?.by === "founder" && !samePlace(area.place, a.measured.place ?? null)) {
    changes.push({ kind: "place", declared: placeText(area.place), measured: placeText(a.measured.place) });
  }

  // Order is the customer's own and a reordering is not a change: what is
  // compared is the *set*, because that is what a re-measurement uses.
  const declaredSet = [...a.declared.rivals].sort();
  const measuredSet = [...a.measured.rivals].sort();
  const sameRivals =
    declaredSet.length === measuredSet.length &&
    declaredSet.every((domain, i) => domain === measuredSet[i]);
  if (!sameRivals) {
    changes.push({
      kind: "rivals",
      declared: rivalsAsStated(a.declared.rivals),
      measured: rivalsAsStated(a.measured.rivals),
    });
  }

  return changes;
}
