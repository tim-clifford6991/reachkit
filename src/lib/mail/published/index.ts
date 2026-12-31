// BUILD §12 — the occasion of the `published` mail: one message with the live address and all four
// check outcomes, whatever they were. The outcome never enters the decision to send; only an
// unrecorded check, a page without an address or no account stops it. The customer's switch is
// asked inside `sendEmail`, which the outcome never reaches either. Page 1 only (docs/SPEC.md §8
// The first page's live mail only): later pages are told in the Monday mail. It lives here, not in
// `src/lib/publish/verify/`, so publishing does not import the mail seam; the job runs the check,
// then tells.
import { dbAdmin } from "@/lib/db";
import { countedBy } from "@/lib/measure/published";
import { writtenTitle } from "@/lib/presentation/page-title";
import { tellingFor } from "@/lib/publish/verify";
import type { CheckId } from "@/lib/publish/verify/checks";
import { siteZone } from "@/lib/scan/weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { firstLinesText } from "../templates/first-page";
import { tellOwner } from "../ops/incident";
import { sendEmail } from "../send";
import { buildPublished, type PublishedPage } from "../templates/published";

/** Why a telling did not go out: every arm reported, and none is "a check failed". */
export type PublishedTellingOutcome =
  | { sent: true; id: string }
  | { sent: false; reason: "no-check-recorded" | "not-first-page" | "no-account" | "mail" };

/** Sends the `published` mail for one publication, from the hourly publish tick right after the check, in every arm. */
export async function sendPublishedMail(publicationId: string): Promise<PublishedTellingOutcome> {
  const telling = await tellingFor(publicationId);
  if (telling === null) return { sent: false, reason: "no-check-recorded" };
  if (!(await isFirstLivePage(publicationId, telling.siteId))) return { sent: false, reason: "not-first-page" };

  const { data: sites, error: siteError } = await dbAdmin()
    .from("sites")
    .select("id, user_id, timezone, domain")
    .eq("id", telling.siteId)
    .limit(1);
  if (siteError !== null) {
    throw new Error(`sendPublishedMail(${publicationId}): ${siteError.message}`);
  }
  const site = sites?.[0];
  if (site === undefined) return { sent: false, reason: "no-account" };

  // Before the customer's mail, so their own switch never hides a fault on an address we run. A page the check did not find passed none. The test customer's pages are kept from Google on purpose.
  const failed: readonly CheckId[] = telling.result.outcome === "found" ? telling.failed : ["reachable"];
  if (telling.opens !== undefined && failed.length > 0 && !isTestCustomer(site.domain)) await tellOwner("first-page-failed", failed.map((check) => `${check} ${site.domain ?? new URL(telling.liveUrl).hostname}`));

  const { data: users, error: userError } = await dbAdmin()
    .from("users")
    .select("email")
    .eq("id", site.user_id)
    .limit(1);
  if (userError !== null) {
    throw new Error(`sendPublishedMail(${publicationId}): ${userError.message}`);
  }
  const to = users?.[0]?.email;
  if (to === undefined) return { sent: false, reason: "no-account" };

  const page = await pageOf(publicationId).catch(() => null);
  const mail = buildPublished({ telling, timeZone: siteZone(site.timezone), counting: await countsVisits(telling.siteId), ...(page === null ? {} : { page }) });
  const result = await sendEmail({
    kind: "published",
    to,
    event: publicationId,
    userId: site.user_id,
    subject: mail.subject,
    preheader: mail.preheader,
    blocks: mail.blocks,
    reason: mail.reason,
  });

  if (result.sent) return { sent: true, id: result.id };
  // A page is verified once, so a lost first-page mail is told; the customer's own switch or suppression is not a loss.
  if (result.reason !== "preference-off" && result.reason !== "suppressed") await tellOwner("mail-unsent", [`published:${result.reason} ${telling.liveUrl.replace(/^https?:\/\//, "")}`]);
  return { sent: false, reason: "mail" };
}

/** Whether this is the site's first page, or the version that replaced it before any check: told once, on its first check.
 *  A page taken down later still counts: the customer was told about page 1. */
async function isFirstLivePage(publicationId: string, siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("id, live_url, verify")
    .eq("site_id", siteId)
    .not("published_at", "is", null)
    .order("published_at", { ascending: true });
  if (error !== null) throw new Error(`sendPublishedMail(${publicationId}): ${error.message}`);
  const [first] = data;
  if (first === undefined || first.id === publicationId) return true;
  const keyOf = (row: typeof first): string => countedBy({ id: row.id, url: row.live_url });
  const versions = data.filter((row) => keyOf(row) === keyOf(first));
  return versions.some((row) => row.id === publicationId) && versions.every((row) => row.id === publicationId || row.verify == null);
}

/** The live page's title and first lines, as the page-ready mail draws them; `null` where unread, so the address row stands in. */
async function pageOf(publicationId: string): Promise<PublishedPage | null> {
  const { data } = await dbAdmin().from("publications").select("draft_id").eq("id", publicationId).limit(1);
  const draftId = data?.[0]?.draft_id;
  if (draftId === undefined) return null;
  const read = await dbAdmin()
    .from("drafts")
    .select("title, body_md, written:meta->pack->locale->language, sites(language)")
    .eq("id", draftId)
    .limit(1);
  const row = read.data?.[0];
  if (row?.title === undefined || row.title === null || row.title === "") return null;
  return { title: writtenTitle(row), markdown: firstLinesText(row.body_md ?? "") };
}

/** Visits are counted only on a connected address, never while it waits; unread, no line. */
async function countsVisits(siteId: string): Promise<boolean> {
  const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
  const host = await hostedHostFor(siteId).catch(() => null);
  return host !== null && host.state === "live" && host.hostname !== "";
}
