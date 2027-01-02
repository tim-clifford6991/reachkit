// What counts as naming a business in a page's words — one answer for the business itself and for each rival.
import { SHAPES } from "@/lib/locale/language";
import { ordinaryOf } from "@/lib/measure/drivers";
import { escapeRegExp } from "@/lib/regexp";
import { spelledAlike } from "@/lib/spelling";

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

/** A word as a name may hold it: "Joe's", "H&M", "Booking.com", so an address never reads as the name in it. */
const WORD_RE = /[\p{L}\p{N}]+(?:['’.&][\p{L}\p{N}]+)*/gu;

/** `title` with the business's own name as the business spells it, whatever casing, accent or apostrophe it was given.
 *  A name that is only ordinary words ("Move") is taken for the name in a comparison alone: "How to Move House" stands. */
export function ownSpelled(title: string, name: string | null | undefined): string {
  const held = [...(name ?? "").matchAll(WORD_RE)], end = held.at(-1);
  if (end === undefined) return title;
  const own = name!.slice(held[0]!.index, end.index + end[0].length);
  if (ordinaryOf(own) !== null && !SHAPES.comparison.test(title.toLowerCase())) return title;
  const words = [...title.matchAll(WORD_RE)];
  return words.reduceRight((text, { index }, i) => {
    const last = words[i + held.length - 1];
    if (last === undefined) return text;
    const said = title.slice(index, last.index + last[0].length);
    const run = [said, said.replace(/['’]s$/iu, "")].find((each) => !/[:?!,–—]/u.test(each) && spelledAlike(each, own));
    return run === undefined ? text : text.slice(0, index) + own + text.slice(index + run.length);
  }, title);
}
