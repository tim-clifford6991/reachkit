// SPEC §7 — which pages may state the site's own measurements. A leaf with no db, so the pipeline
// reads the policy without reaching the report read in `report-facts.ts`.
import type { WrittenType } from "@/lib/opportunities/content-type";

/** Whether a page of this type may state the site's own measurements: only a research page may. */
export function reportFactsAllowed(type: WrittenType): boolean {
  return type === "research";
}
