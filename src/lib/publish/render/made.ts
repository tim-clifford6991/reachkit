// SPEC §7 — the note on how a published page was made, one line under the byline. Both numbers are the row's own
// (`drafts.meta.factsUsed` read from the site, `drafts.meta.rulesChecked`), via `./made-counts.ts`; with neither, no note.
import { copy } from "@/lib/presentation/copy";
import type { MadeCounts } from "./made-counts";
import type { Say } from "./markdown";

export { madeCounts, type MadeCounts } from "./made-counts";

/** The line, in the page's own language (D66); absent is English. */
export function madeLine(a: { counts: MadeCounts; site: string; say?: Say }): string {
  const say = a.say ?? copy;
  const rules = String(a.counts.rules);
  return a.counts.facts === 1
    ? say("hosted.made.one", { site: a.site, rules })
    : say("hosted.made", { facts: String(a.counts.facts), site: a.site, rules });
}

/** The words of a heading, for finding the sources list among them. */
function headingKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Whether a heading is the sources list code ends a page with
 *  (`generate/pipeline/sources.ts`), in English or the page's language. */
export function isSourcesHeading(text: string, say: Say = copy): boolean {
  const key = headingKey(text);
  return key === headingKey(copy("body.sources.heading")) || key === headingKey(say("body.sources.heading"));
}
