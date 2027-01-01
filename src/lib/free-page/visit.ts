// SPEC §2 *The free first page*, its two forms: the website, stored at once, then the email address, stored as that website's lead.
// An address is never confirmed: one that has had its page is answered in the same words whatever we hold, and its link goes by mail alone.
import { signToken, readToken } from "@/lib/crypto/keys";
import { takeLimits } from "@/lib/limits";
import { ADDRESS_FORM } from "@/lib/mail/leads/suppress";
import { leadStore, type LeadRow } from "@/lib/mail/leads/store";
import { tellOwner } from "@/lib/mail/ops/incident";
import { normaliseAddress } from "@/lib/mail/leads/suppress";
import type { RefTag } from "@/lib/analytics/ref";
import type { NetworkKey } from "@/lib/scan/admission";
import { parseDomain, type DomainProblem } from "@/lib/scan/domain";
import { isDomainRemoved, siteHolds } from "@/lib/scan/removal";
import { ownerAlias } from "@/lib/account/owner";
import { websiteResolves } from "@/lib/site-address";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { isRunningTest } from "@/lib/test-customer/running";
import { nextDay, standingOf } from "./standing";
import { changeIdle, holdPage, holdWithWords, insertVisit, pageRowFor, visitOf, type PageRow } from "./store";

/** A slow lookup never holds the visitor: the website is then taken as it stands. */
const LOOKUP_MS = 2_000;

export type WebsiteAnswer =
  | { kind: "visit"; visitId: string; domain: string }
  | { kind: "refused"; because: DomainProblem | "not_found" | "limited" | "none" };

/** Removed at its owner's request, or a customer's already: no free page, in one set of words for both. */
export const hasNone = async (domain: string): Promise<boolean> => (await isDomainRemoved(domain)) || (await siteHolds(domain));

/** `network` is `null` for the owner's own page for a contact, which counts against none. */
export async function enterWebsite(a: { typed: string; network: NetworkKey | null; ref: RefTag | null; cameFrom: string | null }): Promise<WebsiteAnswer> {
  const parsed = parseDomain(a.typed);
  if (!parsed.ok) return { kind: "refused", because: parsed.problem };
  const domain = parsed.domain;
  const test = await isRunningTest(domain);
  if (isTestCustomer(domain) && (!test || a.network === null)) return { kind: "refused", because: "no_public_suffix" };
  if (!test && a.network !== null && !(await takeLimits("first_page_site", { network: a.network }))) return { kind: "refused", because: "limited" };
  const found = await Promise.race([websiteResolves(domain), new Promise<true>((resolve) => setTimeout(() => resolve(true), LOOKUP_MS))]);
  if (!found) return { kind: "refused", because: "not_found" };
  const visitId = await insertVisit({ domain, network: a.network, ref: a.ref, cameFrom: a.cameFrom });
  if (await hasNone(domain)) return { kind: "refused", because: "none" };
  await holdPage({ id: visitId, domain });
  return { kind: "visit", visitId, domain };
}

export type EmailAnswer =
  | { kind: "page"; leadId: string; fresh: boolean }
  /** `again` is the lead whose link is mailed once more, where it has one. */
  | { kind: "mailbox"; again: LeadRow | null }
  | { kind: "refused"; because: "invalid" | "not_test_address" | "limited" | "unavailable" | "none" | "no_website" };

/** Whether this lead has used its address's one page: written, or still coming. */
async function used(lead: LeadRow): Promise<boolean> {
  const row = await pageRowFor({ id: lead.scan_id, domain: lead.domain });
  if (row === null) return true;
  const { kind } = standingOf(row);
  return kind !== "failed" && kind !== "ask";
}

/** Dropped unmailed while its website had no free page to give: no request any more, so the address may ask for that website again. */
const isDropped = (lead: LeadRow): boolean => lead.first_page_state === "abandoned" && lead.first_page_failure !== "delivery-failed";

export async function giveEmail(a: { visitId: string; typed: string; network: NetworkKey }): Promise<EmailAnswer> {
  const visit = await visitOf(a.visitId);
  if (visit === null) return { kind: "refused", because: "no_website" };
  const email = normaliseAddress(a.typed), test = await isRunningTest(visit.domain);
  if (!ADDRESS_FORM.test(email)) return { kind: "refused", because: "invalid" };
  // Its mails reach the owner and nobody else.
  if (test && email !== normaliseAddress(ownerAlias(visit.domain))) return { kind: "refused", because: "not_test_address" };
  if (!test && !(await takeLimits("lead", { network: a.network, email }))) return { kind: "refused", because: "limited" };
  if (await hasNone(visit.domain)) return { kind: "refused", because: "none" };

  const store = leadStore();
  // In this order, so a lead another press makes between the two is still found as the same person's.
  const held = await store.leadsForAddress(email), taken = await store.leadsOfScans([visit.id]);
  if (!held.ok || !taken.ok) return { kind: "refused", because: "unavailable" };
  // The visit's own id is known to the browser that entered the website alone, so this is the same person pressing twice.
  const same = taken.leads.find((lead) => lead.email === email && !isDropped(lead));
  if (same !== undefined) return { kind: "page", leadId: same.id, fresh: false };
  for (const lead of held.leads.filter((each) => each.flow && !(each.domain === visit.domain && isDropped(each)))) {
    if (await used(lead)) return { kind: "mailbox", again: lead.first_page_state === "sent" ? lead : null };
  }

  // One lead a visit: its checkout, its mails and its account then name one person.
  const visitId = taken.leads.length === 0 ? visit.id : await insertVisit({ ...visit, network: a.network });
  await want(visitId, visit.domain, test ? null : a.network);
  const lead = await store.insertLead({ scanId: visitId, email, domain: visit.domain });
  if (lead.ok && lead.known !== true && !test) await tellOwner("free-page-asked", []);
  return lead.ok ? { kind: "page", leadId: lead.id, fresh: lead.known !== true } : { kind: "refused", because: "unavailable" };
}

/** A website given up, as after hours without an answer, is tried again for its next visitor. */
const isReopened = (row: PageRow): boolean => {
  const standing = standingOf(row);
  return standing.kind === "failed" && standing.reason === "gave_up" && row.record.sentence === undefined && (row.record.notBefore ?? "") <= new Date().toISOString();
};

/** Counts a new page against the network before anything is paid for; one over the day's number is kept for the next day. `null` counts against none. */
export async function want(visitId: string, domain: string, network: NetworkKey | null): Promise<void> {
  await holdPage({ id: visitId, domain });
  const owed = async () => {
    const row = await pageRowFor({ id: visitId, domain });
    return row !== null && row.claimedAt === null && (row.state === "writing" ? row.record.wanted !== true : isReopened(row)) ? row : null;
  };
  let row = await owed();
  if (row === null) return;
  const today = network === null || (await takeLimits("first_page", { network }, false));
  for (; row !== null; row = await owed()) {
    const { saved, stages, failure, rev } = row.record;
    // Of a page given up, what was paid for stays.
    const known = row.state === "writing" ? { stages, failure } : {};
    if (await changeIdle(row, { ...known, saved, rev, wanted: true, startedAt: new Date().toISOString(), ...(today ? {} : { notBefore: nextDay(new Date()) }) })) return;
  }
}

/** The visitor's own words, where their website could not be read or left nothing to write; false where it is not asked for. They are kept as data, cut at `chars`. */
export async function tellBusiness(lead: LeadRow, words: string, a: { chars: number; network: NetworkKey }): Promise<boolean> {
  const row = await pageRowFor({ id: lead.scan_id, domain: lead.domain });
  if (row === null || standingOf(row).kind !== "ask") return false;
  const today = await takeLimits("first_page", { network: a.network }, false);
  return holdWithWords(lead.scan_id, row, { sentence: words.replace(/\s+/g, " ").trim().slice(0, a.chars), ...(today ? {} : { notBefore: nextDay(new Date()) }) });
}

/** Signs the link of the person who gave the address: the first screen after the form, and the mail. Without it no screen or checkout shows the address. */
const OWN_LINK = "reachkit/free-page-own-link/v1";
export const OWN_KEY = "m";

export const ownToken = (leadId: string): string => signToken(OWN_LINK, leadId);
export const isOwn = (leadId: string, token: unknown): boolean => typeof token === "string" && readToken(OWN_LINK, token) === leadId;

/** The page's address for that person, as a path. */
export const ownPath = (leadId: string, hash = ""): string => `/first-page/${leadId}?${OWN_KEY}=${ownToken(leadId)}${hash}`;

/** `s…@example.com`: enough for its owner to know it, too little for anyone else. */
export const shortAddress = (email: string): string => `${email.slice(0, 1)}…${email.slice(email.indexOf("@"))}`;

