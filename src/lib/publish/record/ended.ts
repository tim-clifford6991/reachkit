// SPEC §7 *No day is silent* — who took a page off its day, when, and the page its address answers with now.
import { publishDb } from "../db";
import { ADDRESS_COLUMNS, toAddressRow, type AddressJoin } from "../destinations/hosted/answer";
import { addressOf, slugOf } from "../destinations/hosted/moved";
import type { AddressNow } from "../destinations/hosted/store";
import type { State, TransitionRecord } from "../types";

/** The reason older records hold for a version the system undid; nothing writes it any more. */
const RESTORE_EARNING = "restore:earning";

/** `into` is the live page the address leads to; `version` is another version live at the same address. */
export type PageEnd = { at: Date } & ({ kind: "stopped" | "withdrawn" } | { kind: "merged" | "moved" | "restored" | "version"; into: { title: string | null; url: string } });
interface Ending { draftId: string; state: State; transitions: unknown; publicationId: string | null }

/** How each page that left its day ended; one the system stopped before it was live has none. */
export async function endsOf(siteId: string, pages: readonly Ending[], addressNow: AddressNow): Promise<ReadonlyMap<string, PageEnd>> {
  const ends = new Map<string, PageEnd>();
  const down: { page: Ending; at: Date; reason: string | undefined }[] = [];
  for (const page of pages) {
    const last = page.state !== "skipped" && page.state !== "unpublished" ? undefined : (Array.isArray(page.transitions) ? (page.transitions as Partial<TransitionRecord>[]) : []).filter((move) => move?.to === page.state).at(-1);
    if (last?.at === undefined) continue;
    const at = new Date(last.at);
    // A merge the customer approved carries their name, and is no stop of theirs.
    if (last.actor?.kind === "customer" && last.reason !== "moved") ends.set(page.draftId, { kind: "stopped", at });
    else if (page.state === "unpublished") down.push({ page, at, reason: last.reason });
  }
  if (down.length === 0) return ends;
  const { data, error } = await publishDb().from<AddressJoin>("publications").select(ADDRESS_COLUMNS).eq("site_id", siteId).eq("destination", "hosted").order("published_at", { ascending: false });
  if (error !== null || data === null) throw new Error(`endsOf(${siteId}): could not read the site's addresses`);
  const rows = data.map(toAddressRow);
  const led = down.map((end) => {
    const own = rows.find((row) => row.id === end.page.publicationId), slug = slugOf(own?.live_url ?? "");
    const address = slug === null ? null : addressOf(rows, slug);
    return { ...end, own, state: address?.state, to: address?.state === "live" || address?.state === "moved" ? rows.find((row) => row.id === address.publicationId) : undefined };
  });
  const titles = await publishDb().from<{ id: string; drafts: { title: string | null } | null }>("publications").select("id, drafts(title)").in("id", led.flatMap((end) => end.to?.id ?? []));
  for (const { page, at, reason, own, state, to } of led) {
    const undone = reason === RESTORE_EARNING && (to?.published_at ?? "") < (own?.published_at ?? "");
    const into = { title: titles.data?.find((row) => row.id === to?.id)?.drafts?.title ?? null, url: addressNow({ destination: "hosted", liveUrl: to?.live_url ?? "" }) };
    ends.set(page.draftId, to === undefined ? { kind: "withdrawn", at } : { kind: state === "live" ? (undone ? "restored" : "version") : own?.merged_into != null ? "merged" : "moved", at, into });
  }
  return ends;
}
