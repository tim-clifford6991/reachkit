// SPEC §6 *One URL per question*: a live page merged into another is that page's next update, which keeps every section,
// list, table and buyer question of both; the merged address answers 301 only once the update carrying it publishes.
import { PAGE_BLOCKS } from "@/lib/config/constants";
import { liveSections } from "./pipeline/compose";
import type { FaqEntry } from "./pipeline/write";
import { generateStore } from "./store";

const keyOf = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
const itemsOf = (body: string): string[] => body.split("\n").filter((line) => /^\s*(?:\d+[.)]\s|[-*+]\s|\|)/.test(line)).map((line) => keyOf(line.replace(/^\s*(?:\d+[.)]|[-*+])\s+/, "")));
/** Two bodies under one heading as one: the longer where it lists every item and table row of the other, else both. */
const joined = (own: string, other: string): string => {
  const holds = (a: string, b: string) => a.length >= b.length && itemsOf(b).every((item) => itemsOf(a).includes(item));
  return holds(own, other) ? own : holds(other, own) ? other : `${own}\n\n${other}`;
};

/** A version's buyer questions as stored, whole pairs only. */
export const faqIn = (meta: Record<string, unknown> | null): FaqEntry[] => (Array.isArray(meta?.faq) ? (meta.faq as ({ question?: unknown; answer?: unknown } | null)[]) : []).flatMap((entry) => (typeof entry?.question === "string" && typeof entry.answer === "string" ? [{ question: entry.question, answer: entry.answer }] : []));

/** The live page with the merged pages' sections: a heading both hold is `joined`, and one only a merged page holds goes
 *  before the live page's last section, so its closing line stays its last. Pure. */
export function withMerged(own: string, merged: readonly string[]): string {
  const owned = liveSections(own), bodies = new Map(owned.map((section) => [keyOf(section.heading), section.body])), headings = new Map(owned.map((section) => [keyOf(section.heading), section.heading])), added = new Map<string, { heading: string; body: string }>();
  let out = own;
  for (const section of merged.flatMap((markdown) => liveSections(markdown))) {
    const key = keyOf(section.heading), body = bodies.get(key), more = added.get(key), both = body === undefined || body === "" ? body : joined(body, section.body);
    if (body === undefined) added.set(key, more === undefined ? section : { ...more, body: joined(more.body, section.body) });
    // Within the section's own slice, so a line the answer box or takeaways repeat is never the one joined.
    else if (both !== undefined && both !== body) { const at = Math.max(0, out.indexOf(`## ${headings.get(key)}`)); out = out.slice(0, at) + out.slice(at).replace(body, () => (bodies.set(key, both), both)); }
  }
  const block = [...added.values()].map((section) => `## ${section.heading}\n\n${section.body}`).join("\n\n"), at = owned.length === 0 ? -1 : out.lastIndexOf(`## ${owned.at(-1)!.heading}`);
  return block === "" ? out : at === -1 ? `${out.trimEnd()}\n\n${block}\n` : `${out.slice(0, at)}${block}\n\n${out.slice(at)}`;
}

/** The live page an update refreshes with each of `merges` still live folded in, their questions after its own (one past the
 *  FAQ's six as its own section), and the addresses it carries with the version copied, 301 while that version serves. */
export async function mergedLive(siteId: string, merges: readonly string[], own: { markdown: string; faq: FaqEntry[] }): Promise<{ markdown: string; faq: FaqEntry[]; merged?: { url: string; draftId: string }[] }> {
  const live = (await Promise.all(merges.map(async (url) => ({ url, version: await generateStore().liveVersionAt(siteId, url) })))).flatMap(({ url, version }) => ((version?.draft.body_md ?? "").trim() === "" ? [] : [{ url, draftId: version!.draft.id, markdown: version!.draft.body_md!, faq: faqIn(version!.draft.meta as Record<string, unknown> | null) }]));
  const asked = new Set(own.faq.map((entry) => keyOf(entry.question)));
  const more = live.flatMap((page) => page.faq).filter((entry) => !asked.has(keyOf(entry.question)) && asked.add(keyOf(entry.question))), room = Math.max(0, PAGE_BLOCKS.faq.max - own.faq.length);
  return live.length === 0 ? own : { markdown: withMerged(own.markdown, [...live.map((page) => page.markdown), more.slice(room).map((entry) => `## ${entry.question}\n\n${entry.answer}`).join("\n\n")]), faq: [...own.faq, ...more.slice(0, room)], merged: live.map(({ url, draftId }) => ({ url, draftId })) };
}
