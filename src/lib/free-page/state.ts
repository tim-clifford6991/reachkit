// What `/first-page/{leadId}` shows a lead of the free first page's own flow, from stored rows alone.
import { dbAdmin } from "@/lib/db";
import { accessCause } from "@/lib/account/billing";
import type { LeadRow } from "@/lib/mail/leads/store";
import { keptDay } from "./day";
import { pageGoesFirst } from "./live";
import { standingOf, type Standing } from "./standing";
import { askedAt, pageRowFor } from "./store";

export type FlowState =
  | {
      kind: "flow";
      leadId: string;
      scanId: string;
      domain: string;
      /** The lead's address, for the person who gave it alone (`isOwn`); `null` on a page the owner made for a contact. */
      email: string | null;
      /** When a contact's link stops working; a lead's has no such day to tell. */
      endsAt?: Date;
      /** Written from the visitor's own words, the website never read. */
      words: boolean;
      standing: Standing;
      /** On a kept page alone: the day it is surely written, or `null` where none can be promised. */
      day?: string | null;
    }
  /** Paid, and setup not finished. `first`: its page goes live first, by itself. */
  | { kind: "setup"; domain: string; first: boolean }
  /** The website has a customer, and whoever opened this is not signed in as them, or their plan has ended: signing in is the way on. */
  | { kind: "taken"; domain: string };

async function setUp(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("setup_completed_at").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`free-page.setUp: ${error.message}`);
  return data[0]?.setup_completed_at != null;
}

/** The signed-in customer's own site where it is this lead's website, `"taken"` for anyone else or once its plan has ended, or `null` while the website is for sale. */
export async function soldAs(lead: Pick<LeadRow, "scan_id" | "domain">): Promise<string | null> {
  const { data, error } = await dbAdmin().from("sites").select("id").or(`provisioned_from_scan_id.eq.${lead.scan_id},domain.eq."${lead.domain}"`);
  if (error !== null) throw new Error(`free-page.soldAs: ${error.message}`);
  if (data.length === 0) return null;
  const { pageSession } = await import("@/lib/account/identity");
  const own = (await pageSession())?.siteId;
  return own == null || !data.some((site) => site.id === own) || (await accessCause(own)) === "ended" ? "taken" : own;
}

/** Whose link it is: a lead's, or a contact's the owner made it for. */
export type LinkOf = Pick<LeadRow, "id" | "scan_id" | "domain"> & { readonly email: string | null; readonly endsAt?: Date };

/** The state, or the site it was bought as once that is set up. */
export async function flowStateOf(lead: LinkOf, now: Date): Promise<FlowState | { kind: "site"; siteId: string }> {
  const siteId = await soldAs(lead);
  if (siteId === "taken") return { kind: "taken", domain: lead.domain };
  if (siteId !== null) return (await setUp(siteId)) ? { kind: "site", siteId } : { kind: "setup", domain: lead.domain, first: await pageGoesFirst(siteId).catch(() => false) };
  const row = await pageRowFor({ id: lead.scan_id, domain: lead.domain });
  // The job makes the row where the form could not.
  const standing: Standing = row === null ? { kind: "writing", stages: [], startedAt: now.toISOString() } : standingOf(row);
  return {
    kind: "flow",
    leadId: lead.id,
    scanId: lead.scan_id,
    domain: lead.domain,
    email: lead.email,
    ...(lead.endsAt === undefined ? {} : { endsAt: lead.endsAt }),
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
