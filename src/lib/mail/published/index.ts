// BUILD §12 — the occasion of the `published` mail: one message with the live address and all four check outcomes, whatever they were (REQ-062 c5).
// The outcome never enters the decision to send; only an unrecorded check, a page without an address or no account stops it.
// The customer's switch is asked inside `sendEmail`, which the outcome never reaches either.
// Page 1 only (docs/SPEC.md §8 The first page's live mail only): later pages are told in the Monday mail.
// It lives here, not in `src/lib/publish/verify/`, so publishing does not import the mail seam; the job runs the check, then tells.
import { dbAdmin } from "@/lib/db";
import { pageTitle } from "@/lib/presentation/page-title";
import { tellingFor } from "@/lib/publish/verify";
import { firstLines } from "../draft-ready";
import { tellOwner } from "../ops/incident";
import { sendEmail } from "../send";
import { buildPublished, type PublishedPage } from "../templates/published";

/** Why a telling did not go out: every arm reported, and none is "a check failed". */
export type PublishedTellingOutcome =
  | { sent: true; id: string }
  | { sent: false; reason: "no-check-recorded" | "not-first-page" | "no-account" | "mail" };

interface SiteRow {
  id: string;
  user_id: string;
  timezone: string | null;
}

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}
interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  not(column: string, operator: string, value: unknown): MinimalQuery<T>;
  order(column: string, options: { ascending: boolean }): MinimalQuery<T>;
  limit(n: number): MinimalQuery<T>;
}
interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

/** The narrow cast `src/lib/publish/db.ts` documents: `sites.timezone` is missing from the generated `Database` type. */
function untyped(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

/** The site's zone, else UTC: a missing setting must not withhold the mail. */
const FALLBACK_ZONE = "UTC";

/** Sends the `published` mail for one publication, from the `publish/verify` job right after the check, in every arm. */
export async function sendPublishedMail(publicationId: string): Promise<PublishedTellingOutcome> {
  const telling = await tellingFor(publicationId);
  if (telling === null) return { sent: false, reason: "no-check-recorded" };
  if (!(await isFirstLivePage(publicationId, telling.siteId))) return { sent: false, reason: "not-first-page" };

  const { data: sites, error: siteError } = await untyped()
    .from<SiteRow>("sites")
    .select("id, user_id, timezone")
    .eq("id", telling.siteId)
    .limit(1);
  if (siteError !== null) {
    throw new Error(`sendPublishedMail(${publicationId}): ${siteError.message}`);
  }
  const site = sites?.[0];
  if (site === undefined) return { sent: false, reason: "no-account" };

  const { data: users, error: userError } = await untyped()
    .from<{ email: string }>("users")
    .select("email")
    .eq("id", site.user_id)
    .limit(1);
  if (userError !== null) {
    throw new Error(`sendPublishedMail(${publicationId}): ${userError.message}`);
  }
  const to = users?.[0]?.email;
  if (to === undefined) return { sent: false, reason: "no-account" };

  const page = await pageOf(publicationId).catch(() => null);
  const mail = buildPublished({ telling, timeZone: site.timezone ?? FALLBACK_ZONE, counting: await countsVisits(telling.siteId), ...(page === null ? {} : { page }) });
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

/** Whether no other publication of the site went live before this one. A
 *  page taken down later still counts: the customer was told about page 1. */
async function isFirstLivePage(publicationId: string, siteId: string): Promise<boolean> {
  const { data, error } = await untyped()
    .from<{ id: string }>("publications")
    .select("id")
    .eq("site_id", siteId)
    .not("published_at", "is", null)
    .order("published_at", { ascending: true })
    .limit(1);
  if (error !== null) throw new Error(`sendPublishedMail(${publicationId}): ${error.message}`);
  const first = data?.[0];
  return first === undefined || first.id === publicationId;
}

/** The live page's title and first lines, as the page-ready mail draws them; `null` where unread, so the address row stands in. */
async function pageOf(publicationId: string): Promise<PublishedPage | null> {
  const { data } = await untyped().from<{ draft_id: string }>("publications").select("draft_id").eq("id", publicationId).limit(1);
  const draftId = data?.[0]?.draft_id;
  if (draftId === undefined) return null;
  const read = await untyped()
    .from<{ title: string | null; body_md: string | null; sites?: { language: string | null } | null }>("drafts")
    .select("title, body_md, sites(language)")
    .eq("id", draftId)
    .limit(1);
  const row = read.data?.[0];
  if (row?.title === undefined || row.title === null || row.title === "") return null;
  return { title: pageTitle(row.title, row.sites?.language), markdown: firstLines(row.body_md ?? "") };
}

/** Visits are counted only on a connected hosted address: never on WordPress, never while the address waits; unread, no line. */
async function countsVisits(siteId: string): Promise<boolean> {
  const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
  const host = await hostedHostFor(siteId).catch(() => null);
  return host !== null && host.state === "live" && host.hostname !== "";
}
