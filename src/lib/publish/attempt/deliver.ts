// BUILD §9 — the approve-and-deliver edge: what the engine calls for `publish/execute`.
// Orchestration only; the guards are `machine/`'s, the claim and delivery `./index.ts`'s, the retry
// policy `./retry.ts`'s. Three outcomes, so a page never rests somewhere none describes:
//   · `delivered` — the page is out, and its row carries the moment its live check is due.
//   · `held` — §9's holds move no page; it resumes in the order it was held.
//   · `failed` — the retry policy is applied in this same invocation, so no page rests in `failed` unattended;
//     a page its address can never take is ended there too.
// The kind is read from the row, never the payload: the claim re-reads the site's live destination at the attempt.
// A due retry is never re-sent from here, since `publish/execute`'s key `(draftId, destinationId)` would dedupe it;
// `./due.ts` finds it on the tick.
import { dbAdmin } from "@/lib/db";
import { capture } from "@/lib/analytics";
import { readDestination } from "../destinations/store";
import { isTestCustomer } from "@/lib/test-customer/mark";
import type { GuardDeps } from "../machine";
import type { Actor, FailureReason } from "../types";
import { publish } from "./index";
import type { HeldBy } from "./claim";
import { scheduleRetry, type RetryDecision } from "./retry";

export type ApprovedDelivery =
  | { kind: "delivered"; publicationId: string; alreadyPublished: boolean }
  | { kind: "held"; heldBy: HeldBy }
  | { kind: "taken" }
  | { kind: "failed"; reason: FailureReason; decision: RetryDecision };

/** The job makes every move on this edge; whatever sent the event is already in the page's history. */
const BY: Actor = { kind: "system", job: "publish/execute" };

/** The page's site, for the switch the retry policy reads and the count of published pages, and the page's date. */
async function siteOf(draftId: string): Promise<{ id: string; domain: string | null; date: string | null } | null> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("site_id, scheduled_for, sites(domain)")
    .eq("id", draftId)
    .limit(1);
  if (error !== null || data === null) return null;
  const row = data[0];
  return row === undefined ? null : { id: row.site_id, domain: row.sites?.domain ?? null, date: row.scheduled_for ?? null };
}

export async function deliverApproved(a: {
  draftId: string;
  destinationId: string;
  at?: Date;
  /** Who makes the moves; the job, unless a daily re-attempt names itself. */
  by?: Actor;
  /** The guard facts as `publish()` takes them, for suites; the engine passes none and the real guards run. */
  deps?: GuardDeps;
}): Promise<ApprovedDelivery> {
  const at = a.at ?? new Date();
  const by = a.by ?? BY;
  const destination = await readDestination(a.destinationId);

  // A destination gone or disconnected is a hold, as `destination_working` answers, and it goes out on reconnect.
  // `?? null`: a row read without the column is not a disconnected destination.
  if (destination === null || (destination.deleted_at ?? null) !== null) {
    return { kind: "held", heldBy: "destination_not_working" };
  }

  const result = await publish({
    draftId: a.draftId,
    destination: destination.kind,
    by,
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
  });

  if (result.ok) {
    // The product event, only on the delivery that made the page live; the subject is the site, hashed in the seam.
    if (!result.alreadyPublished) {
      const site = await siteOf(a.draftId);
      if (!isTestCustomer(site?.domain)) await capture("draft_published", { subject: site?.id ?? a.draftId });
    }
    return {
      kind: "delivered",
      publicationId: result.publicationId,
      alreadyPublished: result.alreadyPublished,
    };
  }

  if (result.reason === "held") return { kind: "held", heldBy: result.heldBy };
  if (result.reason === "taken") return { kind: "taken" };

  const site = await siteOf(a.draftId);
  const decision = await scheduleRetry({
    draftId: a.draftId,
    siteId: site?.id ?? "",
    reason: result.reason,
    attemptNo: result.attemptNo,
    by,
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
  });
  // No later attempt can send it, so the page ends and its date is free again.
  if (result.reason === "page_refused" && decision.kind === "needs_attention" && site !== null) {
    await (await import("@/lib/generate")).stopLeftPage({ draftId: a.draftId, siteId: site.id, scheduledFor: site.date, interrupted: true, why: decision.because }, at);
  }
  return { kind: "failed", reason: result.reason, decision };
}
