// BUILD §4.7, §8 — the one writer of `sites.do_not_claim`. Nothing is re-checked here: every page waiting to go out is
// matched against the list as it stands when it is read and again at publish (`outstanding.ts`).
import { dbAdmin } from "@/lib/db";

/** The list, as it is stored: entries trimmed, blanks dropped, order the
 *  customer's own, duplicates removed. Normalising on the way in is what
 *  makes the hash stable — two lists that filter identically must not read
 *  as two different lists and re-check every page for nothing. */
function normaliseClaimList(entries: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (trimmed === "" || out.includes(trimmed)) continue;
    out.push(trimmed);
  }
  return out;
}

/** Writes the customer's do-not-claim list. Throws when the write fails. */
export async function saveDoNotClaim(a: { siteId: string; entries: readonly string[] }): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ do_not_claim: normaliseClaimList(a.entries) }).eq("id", a.siteId);
  if (error !== null) throw new Error(`saveDoNotClaim: could not save the list: ${error.message}`);
}
