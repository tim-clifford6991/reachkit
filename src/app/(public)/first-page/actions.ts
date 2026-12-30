// The free first page's presses (SPEC §2). The two forms ask the switch again: an action answers any request.
// What comes after them answers whoever holds a lead's link: only the forms make one, and its page was promised.
"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { FIRST_PAGE } from "@/lib/config/constants";
import { refOf } from "@/lib/analytics/ref";
import { ownersLink } from "@/lib/free-page/owners";
import { flowOnly } from "@/lib/free-page/switch";
import { enterWebsite, giveEmail, isOwn, OWN_KEY, ownPath, tellBusiness } from "@/lib/free-page/visit";
import { leadStore, type LeadRow } from "@/lib/mail/leads/store";
import { ASK } from "@/lib/mail/templates/first-page/flow";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { visitOf } from "@/lib/free-page/store";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { REFUSED_MARKER } from "@/lib/account/identity/addresses";
import { now } from "@/lib/config/now";

/** What a form says after a press that led nowhere: the problem, and what was typed, still in its field. */
export interface Asked {
  readonly problem?: string;
  readonly typed?: string;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/** Runs after the answer, so nothing slow holds the visitor; the hourly tick makes good what fails here. */
function later(what: string, body: () => Promise<unknown>): void {
  after(() => body().catch((error: unknown) => console.warn(JSON.stringify({ event: "free_page_later_failed", what, detail: String(error) }))));
}

const write = (leadId: string, again?: string): void => later("write", async () => (await import("@/jobs/lead-first-page")).sendFirstPage(leadId, again));

const SITE_PROBLEM = {
  empty: "landing.problem.empty",
  not_a_hostname: "landing.problem.not-a-hostname",
  ip_literal: "landing.problem.ip-literal",
  no_public_suffix: "landing.problem.no-public-suffix",
  too_long: "landing.problem.too-long",
  not_found: "flow.site.not-found",
  limited: "flow.site.limited",
} as const satisfies Record<string, CopyKey>;

export async function sendWebsite(_: Asked, form: FormData): Promise<Asked> {
  const typed = field(form, "website").slice(0, 300), parsed = parseDomain(typed);
  await flowOnly(parsed.ok ? parsed.domain : undefined);
  // The page of ours that led here, as a path alone.
  const cameFrom = /^\/[^?#\s]{0,200}/.exec(field(form, "from"))?.[0] ?? null;
  const answer = await enterWebsite({ typed, network: networkKeyOf(await headers()), ref: refOf(field(form, "ref")), cameFrom });
  if (answer.kind === "refused") {
    if (answer.because === "none") redirect("/first-page?said=none");
    return { problem: copy(SITE_PROBLEM[answer.because]), typed };
  }
  later("read", async () => (await import("@/lib/free-page/write")).readAhead({ id: answer.visitId, domain: answer.domain }));
  redirect(`/first-page/email?visit=${answer.visitId}`);
}

const EMAIL_PROBLEM = { invalid: "lead.invalid_address", not_test_address: "flow.email.test-address", limited: "flow.email.limited", unavailable: "lead.unavailable" } as const satisfies Record<string, CopyKey>;

export async function sendEmailAddress(visitId: string, _: Asked, form: FormData): Promise<Asked> {
  await flowOnly((await visitOf(visitId))?.domain);
  const typed = field(form, "email").slice(0, 320);
  const answer = await giveEmail({ visitId, typed, network: networkKeyOf(await headers()) });
  if (answer.kind === "refused") {
    if (answer.because === "none") redirect("/first-page?said=none");
    if (answer.because === "no_website") redirect("/first-page");
    return { problem: copy(EMAIL_PROBLEM[answer.because]), typed };
  }
  if (answer.kind === "mailbox") {
    const { again } = answer;
    if (again !== null) later("mail again", async () => (await import("@/lib/free-page/deliver")).mailAgain(again, new Date()));
    redirect(`/first-page/email?visit=${visitId}&said=mailbox`, RedirectType.replace);
  }
  if (answer.fresh) write(answer.leadId);
  // Back from the page never shows the form again.
  redirect(ownPath(answer.leadId), RedirectType.replace);
}

/** A page once asked for answers its link and its buttons whatever the switch says since. */
async function flowLead(leadId: string): Promise<LeadRow> {
  const read = await leadStore().readLead(leadId);
  if (!read.ok || read.lead?.flow !== true) redirect("/first-page");
  return read.lead;
}

export async function sendWords(leadId: string, because: string, _: Asked, form: FormData): Promise<Asked> {
  const typed = field(form, "sells");
  if (typed.trim() === "") return { problem: copy(ASK[because === "no_question" || because === "other_language" ? because : "site_unreadable"].empty) };
  const lead = await flowLead(leadId);
  await tellBusiness(lead, typed, { chars: FIRST_PAGE.sentenceChars, network: networkKeyOf(await headers()) });
  // Asked for in either case: where the website was read meanwhile, its page is what is owed.
  write(leadId, "words");
  redirect(`/first-page/${leadId}`, RedirectType.replace);
}

/** Start: this page's checkout, with the email address filled in only for the person who gave it. */
export async function startFreePage(leadId: string, form: FormData): Promise<void> {
  const lead = (await ownersLink(leadId)) ?? (await flowLead(leadId));
  const [{ offerAt, startCheckoutFrom }, { captureAfterResponse }, { finishedPage }] = await Promise.all([import("@/lib/account/checkout/session"), import("@/lib/analytics"), import("@/lib/free-page/store")]);
  const page = await finishedPage(lead.scan_id);
  if (page === null) redirect(`/first-page/${leadId}`);
  captureAfterResponse("start_pressed", { subject: lead.domain, surface: "report" });
  const own = isOwn(leadId, form.get(OWN_KEY)), back = own ? ownPath(leadId) : `/first-page/${leadId}`;
  // The test customer's checkout is Stripe's test one or none.
  if (isTestCustomer(lead.domain)) redirect((await (await import("@/lib/test-customer/checkout")).testCheckout({ scanId: lead.scan_id, domain: lead.domain, title: page.title, back }, now())) ?? offerAt(back, REFUSED_MARKER, "offer"));
  await startCheckoutFrom({ kind: "first-page", scanId: lead.scan_id, email: own ? lead.email : null, title: page.title }, back, "offer");
}
