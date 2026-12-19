// SPEC §7: what code repairs of a live page's text before an update is written from it, writing no word: a list counted
// again from 1, a repeated link dropped or unwrapped, a link around digits glued into a word unwrapped, a stray bracket
// removed, the body's headings one level down under the title, and a heading that repeats the title or the answer dropped.
// 0¢, no fetch, no model, and the live row is never edited (ADR-080).
import { dedupeLinks } from "../links/apply";
import { hasGluedLink, unglueLinks } from "../links/text";
import { renumberSteps, withoutBodyH1, withoutBrokenLinks, withoutRepeatedHeadings } from "./blocks";

/** The page with every defect code can repair repaired, writing no word:
 *  only a repeated link or heading goes. Unchanged where it has none. Pure. */
export function repairStructure(markdown: string, page: { title?: string } = {}): string {
  const unglued = markdown
    .split("\n")
    .map((line) => (hasGluedLink(line) ? unglueLinks(line) : line))
    .join("\n");
  return renumberSteps(withoutBodyH1(withoutRepeatedHeadings(withoutBrokenLinks(dedupeLinks(unglued)), page.title ?? "")));
}
