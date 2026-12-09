// The read-as chips, kind · industry and where it sells, worded once for the report and the scan that becomes it.
import { COUNTRIES } from "@/lib/locale/locales";
import { fill } from "@/lib/presentation/copy/fill";
import type { BusinessKind } from "@/lib/market/kinds";
import type { BusinessUnderstanding } from "@/lib/business/types";
import type { ReadAsWords } from "./words";

/** The kind's word beside the industry; either alone where the other was not read. */
export function kindAndIndustry(w: ReadAsWords, kind: BusinessKind | null | undefined, category: string | null | undefined): string | null {
  const word = kind == null ? null : w.kind[kind];
  if (word !== null && category != null) return fill(w.what, { kind: word, category });
  return word ?? category ?? null;
}

/** Where the business sells, or null where nothing stored says: a local
 *  business with no town is the measured market's own chip already. */
export function whereLine(w: ReadAsWords, where: BusinessUnderstanding["where"]): string | null {
  if (where.place !== null) return fill(w.local, { place: where.place.name });
  if (where.reach === "national") return fill(w.national, { country: COUNTRIES[where.country].location });
  return where.reach === "international" ? w.international : null;
}
