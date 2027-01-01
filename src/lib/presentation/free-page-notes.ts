// SPEC §2 — where each part of a written free page came from, as `/first-page/{leadId}` draws it.
import { hostOf } from "@/lib/host";
import { formatCount } from "@/lib/presentation/format";
import type { CopyKey } from "@/lib/presentation/copy";
import type { FreePageSection } from "@/lib/scan/report";

/** How many of a section's pages a note names before it counts the rest. */
const NOTE_PAGES = 3;

/** A written line, or a source address the surface sets in its own face inside `free-page.source`. */
export type NoteLine = { kind: "line"; text: CopyKey; vars?: Readonly<Record<string, string | number>> } | { kind: "source"; address: string };

/** A source address as host and path, never a link: nothing leads the reader off their page. */
function addressOf(url: string): string {
  try {
    const at = new URL(url);
    return `${hostOf(url)}${at.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url;
  }
}

/** Each section's note by its heading (`null` is the opening), or `null` unless a section names a page and the stored sections pair, in
 *  order, with the drawn `headings`: never a guess. */
export function freePageNotes(section: FreePageSection | null, headings: readonly string[]): ((heading: string | null) => NoteLine[]) | null {
  const built = section?.built;
  if (section == null || built === undefined || !built.some((entry) => entry.from.length > 0)) return null;
  if (built.length !== headings.length || !built.every((entry, i) => entry.heading === headings[i])) return null;
  return (heading) => {
    if (heading === null) return [{ kind: "line", text: "first-page.note.search", vars: { search: section.target.keyword, volume: formatCount(section.target.volume) } }];
    const from = built.find((entry) => entry.heading === heading)?.from ?? [];
    if (from.length === 0) return [{ kind: "line", text: "first-page.note.none" }];
    const rest = from.length - NOTE_PAGES;
    const more: NoteLine[] = rest <= 0 ? [] : [rest === 1 ? { kind: "line", text: "first-page.note.more.one" } : { kind: "line", text: "first-page.note.more", vars: { n: rest } }];
    return [...from.slice(0, NOTE_PAGES).map((url): NoteLine => ({ kind: "source", address: addressOf(url) })), ...more];
  };
}
