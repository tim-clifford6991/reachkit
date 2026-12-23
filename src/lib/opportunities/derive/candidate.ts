// BUILD §7 — the shape the three family derivations produce.
//
// A `Candidate` is an `Opportunity` minus the three fields the database
// assigns: its id, its status (always `open` at creation) and its creation
// time. Internal to this directory — it is not part of the engine's public
// surface, because nothing outside derivation may hold an opportunity that
// has not been persisted.
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { noRejections, type Opportunity, type ReadTrend, type RejectionCount } from "../types";

/** The search's trend on its evidence, dated by the read, only where the vendor gave one. */
export const trendRead = (trend: Omit<ReadTrend, "at"> | undefined, at: Date): { trend?: ReadTrend } => (trend === undefined ? {} : { trend: { ...trend, at } });

/** The cluster and readiness fields are omitted too: the database defaults
 *  them, and the cluster step that fills them is not this file's. */
export type Candidate = Omit<
  Opportunity,
  "id" | "status" | "createdAt" | "clusterKey" | "absorbedQueries" | "ready" | "unreadyReason"
>;

export interface DerivationResult {
  candidates: Candidate[];
  /** How many targets were looked at, whether or not they became
   *  candidates. `assessed - candidates.length` is the number rejected,
   *  and every rejection lands in exactly one counter below. */
  assessed: number;
  rejected: RejectionCount;
}

export function emptyDerivation(): DerivationResult {
  return { candidates: [], assessed: 0, rejected: noRejections() };
}

/** Letters Unicode does not take apart into a base letter and a mark. */
const LETTERS: Readonly<Record<string, string>> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", ł: "l", þ: "th", ı: "i" };

/** A URL-safe slug from a search. Deterministic and ASCII-only: the same
 *  query always proposes the same slug, which is what lets the partial
 *  unique index recognise a weekly re-derivation of the same target. A
 *  letter outside ASCII is written in ASCII, never dropped (issue 1314):
 *  "zuni café" is `zuni-cafe`, "straße" is `strasse`. In the site's
 *  language (D66) a letter is written as that language writes it without
 *  its accent (SPEC §6, 2026-10-18, issue 1514): a German site's "bäckerei
 *  düsseldorf" is `baeckerei-duesseldorf`. It names a new page's address
 *  only: a live page keeps the address it was published at. */
export function slugify(query: string, language: Language = "en"): string {
  const own = languagePack(language).slugLetters;
  // Composed first (NFC): an "ä" typed as "a" plus a combining mark is one letter to the language's own rule.
  return query
    .normalize("NFC")
    .toLowerCase()
    .replace(/./gu, (letter) => own[letter] ?? letter)
    .replace(/[ßæœøđðłþı]/g, (letter) => LETTERS[letter] ?? letter)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
