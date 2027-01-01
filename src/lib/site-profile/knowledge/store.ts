// SPEC §5 — the stored half of the knowledge base that a crawl reads: `site_profiles.knowledge`,
// beside the profile it belongs to.
//
// Domain-keyed and derived, as the row is (`../store.ts`): a read replaces
// it. The founder's answers are not here — they are the site's own, in
// `site_profile_edits.answers` (`../business/edits.ts`).
import { z } from "zod";
import { dbAdmin, type Json } from "@/lib/db";
import { PAGE_READING_SCHEMA } from "./extract";
import { NO_KNOWLEDGE, type StoredKnowledge } from "./types";

const PAGE_SCHEMA = z.object({ url: z.string(), hash: z.string(), reading: PAGE_READING_SCHEMA });

const STORED_SCHEMA = z.object({
  pages: z.array(z.unknown()),
  readAt: z.string().nullable(),
  // Absent on an older reading.
  demoPhrases: z.array(z.string()).default([]),
  hours: z.array(z.object({ text: z.string(), url: z.string() })).default([]),
});

/** The column as a reading, or nothing where it holds another shape. A page of another shape is dropped alone: the rest
 *  would be paid for again. */
export function storedKnowledgeOf(value: unknown): StoredKnowledge {
  const parsed = STORED_SCHEMA.safeParse(value);
  if (!parsed.success) return NO_KNOWLEDGE;
  const dropped: unknown[] = [];
  const pages = parsed.data.pages.flatMap((stored) => {
    const page = PAGE_SCHEMA.safeParse(stored);
    if (page.success) return [page.data];
    dropped.push((stored as { url?: unknown } | null)?.url ?? null);
    return [];
  });
  if (dropped.length > 0) console.warn(JSON.stringify({ event: "stored_knowledge_dropped", pages: dropped, kept: pages.length }));
  return { ...parsed.data, pages };
}

/** What the last read stored for `domain`; nothing where none has run. */
export async function readStoredKnowledge(domain: string): Promise<StoredKnowledge> {
  const { data, error } = await dbAdmin().from("site_profiles").select("knowledge").eq("domain", domain).limit(1);
  if (error) throw new Error(`knowledge: could not read ${domain}: ${error.message}`);
  return storedKnowledgeOf(data?.[0]?.knowledge);
}

/** Replaces the stored reading. The profile's row exists: the pass that
 *  calls this has just written it. */
export async function writeStoredKnowledge(domain: string, knowledge: StoredKnowledge): Promise<void> {
  const { error } = await dbAdmin().from("site_profiles").update({ knowledge: knowledge as unknown as NonNullable<Json> }).eq("domain", domain);
  if (error) throw new Error(`knowledge: could not write ${domain}: ${error.message}`);
}
