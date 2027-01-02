// What counts as naming a business in a page's words — one answer for the business itself and for each rival. Browser code reads it.
import { escapeRegExp } from "@/lib/regexp";

const folded = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "");
/** Every word in lower case: "40 square metres" does not name Square. */
const PLAIN_RE = /^[\p{Ll}\s'’&-]+$/u;

/** Whether `text` names the business: its domain in any case, or its name or its domain's label ("OtterlyAI" for
 *  otterly.ai) as whole words written as a name. Accents aside. A label of one or two letters names nothing. */
export function namesBrand(text: string, a: { businessName: string | null; domain: string }): boolean {
  const words = folded(text), name = folded(a.businessName?.trim() ?? ""), domain = folded(a.domain.trim());
  const label = domain.split(".")[0] ?? "";
  const said = (token: string): string[] =>
    token === "" ? [] : (words.match(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(token)}(?![\\p{L}\\p{N}])`, "giu")) ?? []);
  return said(domain).length > 0 || [name, ...(label.length > 2 ? [label, domain.replaceAll(".", "")] : [])].some((token) => said(token).some((hit) => hit === name || !PLAIN_RE.test(hit)));
}
