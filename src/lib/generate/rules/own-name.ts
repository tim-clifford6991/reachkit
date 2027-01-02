// The business's own name in a title, as the business spells it. Server code only: the ordinary-word list is too heavy for a browser.
import { SHAPES } from "@/lib/locale/language";
import { ordinaryOf } from "@/lib/measure/drivers";
import { spelledAlike } from "@/lib/spelling";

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
