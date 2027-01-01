// SPEC §7 — the note on how a published page was made, one line under the byline. Its number is the row's own
// (`drafts.meta.factsUsed` read from the site), via `./made-counts.ts`; without one, no note.
import { copy } from "@/lib/presentation/copy";
import type { MadeCounts } from "./made-counts";
import type { Say } from "./markdown";

export { type MadeCounts } from "./made-counts";

/** The line, in the page's own language; absent is English. */
export function madeLine(a: { counts: MadeCounts; site: string; /** Given where the page stands on the business's own homepage: its facts are from no other website. */ publisher?: string; say?: Say }): string {
  const say = a.say ?? copy;
  if (a.publisher !== undefined) return a.counts.facts === 1 ? say("hosted.made.own.one", { publisher: a.publisher }) : say("hosted.made.own", { facts: String(a.counts.facts), publisher: a.publisher });
  return a.counts.facts === 1
    ? say("hosted.made.one", { site: a.site })
    : say("hosted.made", { facts: String(a.counts.facts), site: a.site });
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
