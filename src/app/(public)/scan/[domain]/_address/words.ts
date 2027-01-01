// SPEC §2 — what the report read the business as, in the copy registry's words.
import { copy, sentence } from "@/lib/presentation/copy";
import { BUSINESS_KIND_NAMES, type BusinessKind } from "@/lib/market/kinds";

export type ReadAsWords = ReturnType<typeof readAsWords>;
export function readAsWords() {
  const kind = {} as Record<BusinessKind, string>;
  for (const name of BUSINESS_KIND_NAMES) kind[name] = copy(`report.read.as.kind.${name}`);
  return {
    kind,
    what: sentence("report.read.as.what"),
    local: sentence("report.read.where.local"),
    national: sentence("report.read.where.national"),
    international: copy("report.read.where.international"),
  };
}
