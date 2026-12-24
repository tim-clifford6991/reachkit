// src/lib/market/prompts/store.ts — `sites.tracked_prompts`, read and
// written (#1162). The weekly pass is the one writer.
import { dbAdmin, type Json } from "@/lib/db";
import { EMPTY_PROMPT_SET, parsePromptSet, type PromptSet } from "./set";

export async function readPromptSet(siteId: string): Promise<PromptSet> {
  const { data, error } = await dbAdmin().from("sites").select("tracked_prompts").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`readPromptSet: ${error.message}`);
  return parsePromptSet(data?.[0]?.tracked_prompts ?? null);
}

export async function writePromptSet(siteId: string, set: PromptSet): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ tracked_prompts: set as unknown as Json }).eq("id", siteId);
  if (error !== null) throw new Error(`writePromptSet: ${error.message}`);
}

/** The questions of a market the site has left are dropped: the pass draws a new set, and the four-week rate starts again at `at`. */
export async function restartPromptSet(siteId: string, at: Date): Promise<void> {
  if ((await readPromptSet(siteId)).prompts.length > 0) await writePromptSet(siteId, { ...EMPTY_PROMPT_SET, rebuiltAt: at.toISOString() });
}
