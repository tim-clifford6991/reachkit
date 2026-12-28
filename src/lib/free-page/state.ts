// What `/first-page/{leadId}` shows a lead of the free first page's own flow, from stored rows alone.
import { dbAdmin } from "@/lib/db";
import { accessCause } from "@/lib/account/billing";
import { siteBoughtBy, type LeadRow } from "@/lib/mail/leads/store";
import { siteHolds } from "@/lib/scan/removal";
import { keptDay } from "./day";
import { standingOf, type Standing } from "./standing";
import { askedAt, pageRowFor } from "./store";

export type FlowState =
  | {
      kind: "flow";
      leadId: string;
      scanId: string;
      domain: string;
      /** The lead's address, for the person who gave it alone (`isOwn`). */
      email: string;
      /** Written from the visitor's own words, the website never read. */
      words: boolean;
      standing: Standing;
      /** On a kept page alone: the day it is surely written, or `null` where none can be promised. */
      day?: string | null;
    }
  /** Paid, and setup not finished. */
  | { kind: "setup"; domain: string }
  /** The website has a customer, and this link is not theirs, or their plan has ended: signing in is the way on. */
  | { kind: "taken"; domain: string };

async function setUp(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("setup_completed_at").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`free-page.setUp: ${error.message}`);
  return data[0]?.setup_completed_at != null;
}

/** The site this lead bought, `"taken"` where its plan has ended or its website is another customer's, or `null` while it is for sale. */
export async function soldAs(lead: LeadRow): Promise<string | null> {
  const siteId = await siteBoughtBy(lead);
  if (siteId !== null) return (await accessCause(siteId)) === "ended" ? "taken" : siteId;
  return (await siteHolds(lead.domain)) ? "taken" : null;
}

/** The state, or the site it was bought as once that is set up. */
export async function flowStateOf(lead: LeadRow, now: Date): Promise<FlowState | { kind: "site"; siteId: string }> {
  const siteId = await soldAs(lead);
  if (siteId === "taken") return { kind: "taken", domain: lead.domain };
  if (siteId !== null) return (await setUp(siteId)) ? { kind: "site", siteId } : { kind: "setup", domain: lead.domain };
  const row = await pageRowFor({ id: lead.scan_id, domain: lead.domain });
  // The job makes the row where the form could not.
  const standing: Standing = row === null ? { kind: "writing", stages: [], startedAt: now.toISOString() } : standingOf(row);
  return {
    kind: "flow",
    leadId: lead.id,
    scanId: lead.scan_id,
    domain: lead.domain,
    email: lead.email,
    words: row?.record.sentence !== undefined,
    standing,
    ...(standing.kind === "kept" ? { day: await keptDay({ askedAt: askedAt(row!), notBefore: standing.notBefore }, now) } : {}),
  };
}

/** Moves whenever the waiting screen has something new to show, and says nothing else. */
export function markOf(state: FlowState | { kind: "site" }): string {
  if (state.kind !== "flow") return state.kind;
  const { standing } = state;
  return standing.kind === "writing" ? `writing ${standing.stages.map((stage) => ("done" in stage ? stage.done : stage.pages)).join(" ")}` : standing.kind;
}
