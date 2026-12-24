// SPEC §6 (owner, D60, issue 1288) — `drafts.meta.intent`, written for a
// page whose intent Monday's verdict filled or matched again. The
// generator writes it with the page's row for every page decided since.
import { dbAdmin, type Json } from "@/lib/db";
import type { PageIntent } from "./intent";

export async function writeIntent(a: { draftId: string; intent: PageIntent }): Promise<void> {
  // Read, then written whole: `meta` holds the page's pack and record, and only the one key is written here.
  const read = await dbAdmin()
    .from("drafts")
    .select("meta")
    .eq("id", a.draftId)
    .limit(1);
  if (read.error) throw new Error(`intent.write: ${read.error.message}`);
  if (read.data === null || read.data.length === 0) return;
  const { error } = await dbAdmin()
    .from("drafts")
    .update({ meta: { ...(read.data[0]?.meta as Record<string, Json> | null | undefined), intent: a.intent as unknown as Json } })
    .eq("id", a.draftId);
  if (error) throw new Error(`intent.write: ${error.message}`);
}
