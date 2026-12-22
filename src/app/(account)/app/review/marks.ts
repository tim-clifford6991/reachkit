// The owner's OK or Flag on a committed row of `/app/review`, kept as append-only `ops_events` rows: the latest per
// (site, opportunity, week) wins. Only this file reads or writes them.
import { revalidatePath } from "next/cache";
import { now } from "@/lib/config/now";
import { isOwner } from "@/lib/account/owner";
import { type OpsEvent, opsEvents, writeOpsEvents } from "@/lib/ops/events";
import { DAY_MS, weekStartFor } from "@/lib/scan/weekly/week";
import { appAccountForWrite } from "../_session/account";
import { markKey, type Mark, type MarkResult, type Marks } from "./model";

const NOTE_MAX = 280;
const CODE_MAX = 40;

/** The review's week, as its UTC Monday: the owner reviews every site at once, whatever its zone. */
export const reviewWeekOf = (at: Date): string => weekStartFor({ at, zone: "UTC" });

/** The latest mark per row of `week`, from rows in any order. Pure. */
export function latestMarks(rows: readonly OpsEvent<"review_mark">[], week: string): Marks {
  const marks = new Map<string, Mark>();
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at))) {
    if (row.siteId === null || row.read?.week !== week || row.read.mark === undefined) continue;
    marks.set(markKey(row.siteId, row.code), { mark: row.read.mark, note: row.read.note ?? null, at: row.at });
  }
  return marks;
}

export async function readMarks(siteIds: readonly string[], week: string): Promise<Marks> {
  if (siteIds.length === 0) return new Map();
  // A week's marks are written from its Monday on; the day before covers any zone's Monday.
  const from = new Date(Date.parse(`${week}T00:00:00.000Z`) - DAY_MS).toISOString();
  return latestMarks(await opsEvents("review_mark", { siteId: siteIds, since: from }), week);
}

async function record(form: FormData): Promise<void> {
  const asking = await appAccountForWrite();
  if (!asking.ok || !(await isOwner(asking.account.userId))) throw new Error("review.mark: not the owner");
  const siteId = String(form.get("site") ?? ""), code = String(form.get("opportunity") ?? ""), mark = form.get("mark");
  if (siteId === "" || code === "" || code.length > CODE_MAX || (mark !== "ok" && mark !== "flag")) throw new Error("review.mark: bad request");
  const note = String(form.get("note") ?? "").trim().slice(0, NOTE_MAX);
  await writeOpsEvents("review_mark", { siteId, code, read: { week: reviewWeekOf(now()), mark, ...(note === "" ? {} : { note }) } });
}

/** Records the owner's press, awaited: a press that did not land answers `failed` beside its row and is never shown as
 *  landed, and the screen stays. */
export async function markRow(_prev: MarkResult, form: FormData): Promise<MarkResult> {
  "use server";
  try {
    await record(form);
  } catch (failure) {
    console.warn(JSON.stringify({ event: "review_mark_failed", detail: String(failure) }));
    return "failed";
  }
  revalidatePath("/app/review");
  return "saved";
}
