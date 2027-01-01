// BUILD §9 · §12 — the telling: what the customer is told, and when the pair changes. It is
// best-effort: autopilot asks for nothing, so no page waits for it. It writes no mail and no
// sentence: the occasion, the copy key and its values. No telling says an approval is needed. The
// destination clause is not part of the pair, or every health flap would re-open the telling;
// `destination_working` holds such a page.
import { dbAdmin, type Json } from "@/lib/db";
import { isBareName } from "@/lib/market/homepage";
import type { DraftView, PublishingSettings, ToldRecord, VetoLink } from "../types";
import { samePair } from "../settings/pair";
import { becomesPublishable, type NotPublishable } from "./predicate";

/** The address the page is bound for is not connected yet, so the telling says so and the mail
 * names no moment. `null` once it is connected. */
export interface DestinationClause {
  site: string;
  copy: "mail.draftReady.dest.addressNotConnected";
}

export type Telling =
  | {
      kind: "interval";
      publishesAt: Date;
      stopAction: VetoLink;
      destination: DestinationClause | null;
      copy: "mail.draftReady.autopilotWindow";
    }
  /** No moment to name yet, so no mail names one. */
  | { kind: "not_yet_tellable"; because: NotPublishable };

export interface TellingInput {
  draft: DraftView;
  /** The stop action, issued by the caller. */
  stopAction?: VetoLink;
}

/** The telling owed now. Async because the destination's health is read at the moment the telling
 * is sent, never from `drafts.told`; everything else is the `DraftView`'s. */
export async function tellingFor(a: TellingInput): Promise<Telling> {
  const destination = await destinationClause(a.draft.siteId);

  const answer = becomesPublishable(withoutHolds(a.draft));
  if (!answer.publishable) return { kind: "not_yet_tellable", because: answer.because };

  return {
    kind: "interval",
    publishesAt: answer.at,
    stopAction: a.stopAction ?? { token: "", expiresAt: a.draft.vetoDeadline },
    destination,
    copy: "mail.draftReady.autopilotWindow",
  };
}

export type ToldAnswer =
  | { told: true }
  | { told: false; because: "never_told" | "pair_changed" };

/** Whether the mail already went out on this pair, so it is sent once per pair: the three pair members and no fourth.
 *  The stored destination clause is not compared, so a health change never re-opens the telling. No setting moves a first page, so it is told once. */
export function toldCurrentPair(d: DraftView): ToldAnswer {
  const record = d.told;
  if (record === null) return { told: false, because: "never_told" };
  return d.first === true || samePair(record.pair, d.governing)
    ? { told: true }
    : { told: false, because: "pair_changed" };
}

/** Writes `drafts.told` after a successful send only, so a failed send leaves the telling owed for the next tick. */
export async function recordTold(
  draftId: string,
  t: Telling,
  pair: PublishingSettings,
  sentAt: Date = new Date(),
  mailed?: boolean
): Promise<void> {
  if (t.kind === "not_yet_tellable") return;
  const record: ToldRecord = {
    pair,
    kind: t.kind,
    publishesAt: t.publishesAt.toISOString(),
    sentAt: sentAt.toISOString(),
    ...(mailed === undefined ? {} : { mailed }),
  };
  const { error } = await dbAdmin()
    .from("drafts")
    .update({ told: record as unknown as Json })
    .eq("id", draftId);
  if (error !== null) {
    throw new Error(`src/lib/publish/publishable: could not record the telling: ${error.message}`);
  }
}

/** The address waiting for its record, read at send time; a live host, a homepage's bare name, no host or a failed read says nothing. */
async function destinationClause(siteId: string): Promise<DestinationClause | null> {
  try {
    const { hostedHostFor } = await import("../destinations/hosted/hostname");
    const host = await hostedHostFor(siteId);
    if (host === null || host.state === "live" || host.hostname === "" || isBareName(host.hostname)) return null;
    return { site: host.hostname, copy: "mail.draftReady.dest.addressNotConnected" };
  } catch {
    return null;
  }
}

/** The draft as the telling reads it: when does it go out. An unsaved edit or claim re-check holds it at the guard but
 *  does not change its date, so they are cleared here. */
function withoutHolds(d: DraftView): DraftView {
  return { ...d, claimRecheckOutstanding: false };
}
