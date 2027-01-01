// SPEC §7 — the number in the note on how a published page was made, read off its row; the sentences are `./made.ts`'s.
// It imports only the host reading because the middleware reaches the hosted store, which reads these, and no copy or renderer may join that graph.
import { hostOf } from "@/lib/host";

export interface MadeCounts {
  /** Facts read from the site itself that the page states. */
  facts: number;
}

/** Whether `url` is an address on `domain` or on a host under it. */
function onSite(url: unknown, domain: string): boolean {
  if (typeof url !== "string") return false;
  const host = hostOf(url);
  const site = hostOf(domain);
  return host === site || host.endsWith(`.${site}`);
}

const FIGURE_RE = /\d+(?:[.,]\d+)*/g;
const figuresOf = (text: string): string[] => text.match(FIGURE_RE) ?? [];
const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
/** A text's sentences, table cells and list items. A link's address is no word of its sentence. */
const saysOf = (text: string) =>
  text.replace(/\]\([^)]*\)/g, "]").split(/(?<=[.!?])\s+|[\n|]+/).map((sentence) => ({ words: wordsOf(sentence), figures: figuresOf(sentence) }));

/** Whether a page states a fact: one of its sentences holds half the words of a sentence of the fact, with every figure of it. */
function states(page: ReturnType<typeof saysOf>, passage: string): boolean {
  return saysOf(passage).some(({ words, figures }) =>
    words.size + figures.length > 0 &&
    page.some((said) => figures.every((figure) => said.figures.includes(figure)) && [...words].filter((word) => said.words.has(word)).length * 2 >= words.size)
  );
}

/** The note's number off the row, or `null` where the page states no fact from the site, so it says nothing. The row's
 *  list also holds the facts of each page the article only links, which a later correction reads. */
export function madeCounts(meta: Readonly<Record<string, unknown>> | null, domain: string, bodyMd: string): MadeCounts | null {
  const used = meta?.factsUsed;
  if (!Array.isArray(used)) return null;
  const page = saysOf(bodyMd);
  const facts = (used as unknown[]).filter((fact) => {
    const { url, passage } = (typeof fact === "object" && fact !== null ? fact : {}) as { url?: unknown; passage?: unknown };
    return onSite(url, domain) && typeof passage === "string" && states(page, passage);
  }).length;
  return facts === 0 ? null : { facts };
}
