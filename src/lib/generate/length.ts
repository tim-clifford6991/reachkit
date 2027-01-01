// SPEC §7 (*Length*) — the one length range, and the one count of a page's words.
//
// Each type's template states its length in words of body text. The writer, the length check and
// the evaluation's grader read this one range, and `bodyWords` is how every one of them counts.
import { sectionBounds, type Template } from "./templates";
import { renderOf } from "./rules/text";

export interface LengthRange {
  floor: number;
  ceiling: number;
}

/** The words a page of this template is held to: its type's own, or a short voice's. `fitted` is the range of the
 *  sections the pack fills alone, its `covered` options and its `questions` among them: no floor, and their share as its
 *  ceiling, so no page is told words its pack cannot source. */
export function lengthRangeFor(
  template: Template,
  a: { questions?: number; covered?: number; voice?: LengthRange | null; kept?: boolean; fitted?: boolean } = {}
): LengthRange {
  const ceiling = Math.min(template.length.ceiling, a.voice?.ceiling ?? Number.MAX_SAFE_INTEGER);
  if (a.fitted !== true) return { floor: (a.voice ?? typeLength(template, a.kept)).floor, ceiling };
  const most = sectionBounds(template).max, fixed = template.sections.filter((section) => section.repeat === undefined).length;
  return { floor: 0, ceiling: Math.round((ceiling * Math.min(most, fixed + (a.covered ?? 0) + (a.questions ?? 0))) / most) };
}

/** A type's own range, with the kept ceiling where the page is a product page. */
export function typeLength({ length }: Template, kept = false): LengthRange {
  return { floor: length.floor, ceiling: kept ? (length.kept ?? length.ceiling) : length.ceiling };
}

/** Words of body text: the words a reader meets, with the Markdown that
 *  sets them — link addresses, heading and list markers, table rules —
 *  taken out. */
export function bodyWords(markdown: string): number {
  const text = renderOf(markdown)
    .replace(/^[ \t]*:::.*$/gm, "")
    .replace(/^[ \t|:-]+$/gm, "")
    .replace(/\|/g, " ");
  return (text.match(/\S+/g) ?? []).length;
}
