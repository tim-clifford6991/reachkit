// BUILD §12, §9 — the occasion of the `draft-ready` mail: the customer is told, on the pair it
// publishes under, the interval to stop it. `tellingFor` picks the telling, `issueVetoLink` mints
// the link, `recordTold` marks it sent. It is best-effort and holds no page. `recordTold` is
// written only after the seam accepted the mail, so a refused send is owed again next tick; a mail
// the customer switched off is a telling declined, so it is recorded. Once per pair, not per page:
// changing the window, publish time or time zone is owed a fresh telling, and `toldCurrentPair` is
// that key. A first page is told once: no setting moves it. It refuses a draft not `in_review`, since a mail at the wrong moment is a false
// statement the caller is least able to see. It lives here, not in the veto leaf, so publishing
// does not import the mail seam for one occasion.
import { hasEnded } from "@/lib/account/billing";
import { dbAdmin } from "@/lib/db";
import { newsToJoin, sendOnboardingMails } from "../onboarding";
import { env } from "@/lib/config/env";
import { readRecordedFact } from "@/lib/generate/fact";
import { neverSized } from "@/lib/opportunities/intent";
import type { TargetEngine } from "@/lib/opportunities/types";
import { BAND_LABELS } from "@/lib/presentation/bands";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { writtenTitle } from "@/lib/presentation/page-title";
import { explainChoice } from "@/lib/opportunities";
import { machineDraftFor } from "@/lib/publish/machine";
import { neverClaimOf, overdueDay, siteHold, waitsItsTurn } from "@/lib/publish/publishable/goes-live";
import {
  issueVetoLink,
  recordTold,
  tellingFor,
  toldCurrentPair,
  vetoLinkPath,
} from "@/lib/publish/publishable";
import { sendEmail, type SendResult } from "../send";
import { pairKeyOf, settingsOf } from "@/lib/publish/settings/pair";
import { siteZone } from "@/lib/scan/weekly/week";
import { hostedHostFor } from "@/lib/publish/destinations/store";
import { addressSecuring } from "@/lib/publish/destinations/view";
import { recordGuide } from "../record";
import {
  buildDraftReady,
  type DraftReadyPage,
  type DraftReadyWhy,
  type TellableTelling,
} from "../templates/draft-ready";
import { firstLinesText } from "../templates/first-page";

/** Why a telling did not go out: every arm reported, so a failure is logged. */
export type DraftReadyOutcome =
  | { sent: true; id: string }
  | {
      sent: false;
      reason:
        | "no-draft"
        | "not-in-review"
        | "already-told"
        | "not-yet-tellable"
        | "no-account"
        | Extract<SendResult, { sent: false }>["reason"];
    };

/** The stop link's absolute address (`GET /veto/{token}`): a mail has no host, so the origin comes from the binding; `vetoLinkPath` owns the path. */
function stopHref(token: string): string {
  return new URL(vetoLinkPath(token), env.NEXT_PUBLIC_APP_URL).toString();
}

/** The publish moment in the customer's zone, else UTC, the zone the page publishes in. */
function writePublishesAt(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

/** Tells the customer their page is in review, called right after the `generating → in_review` move, never before. */
export async function sendDraftReadyMail(a: {
  draftId: string;
  at?: Date;
}): Promise<DraftReadyOutcome> {
  const at = a.at ?? new Date();

  // The machine's own reader, so the pair this mail names is the pair the page publishes under.
  const draft = await machineDraftFor(a.draftId);
  if (draft === null) return { sent: false, reason: "no-draft" };
  if (draft.state !== "in_review") return { sent: false, reason: "not-in-review" };
  if (toldCurrentPair(draft).told) return { sent: false, reason: "already-told" };

  // The link is minted before the telling that carries it; with no window left it is empty and the mail offers no stop.
  const stopAction = await issueVetoLink(a.draftId, at);
  const telling = await tellingFor({ draft, stopAction });
  if (telling.kind === "not_yet_tellable") return { sent: false, reason: "not-yet-tellable" };

  const account = await recipient(draft.siteId, a.draftId);
  if (account === null) return { sent: false, reason: "no-account" };

  // §12's "title, why-data": the draft's title and body and §7's stored evidence, both read, never re-measured or composed.
  const page = await readPage(a.draftId);

  const stored = telling.destination === null ? null : await hostedHostFor(draft.siteId).catch(() => null);
  const securing = stored !== null && addressSecuring(stored.state, stored.reason);
  const record = telling.destination === null || securing ? null : await recordGuide({ siteId: draft.siteId, host: telling.destination.site });
  // Unread, the news goes by itself: the Stop link never waits for it.
  const news = await newsToJoin(draft.siteId, at).catch(() => null);
  const mail = buildDraftReady({
    telling: telling as TellableTelling,
    first: draft.first,
    // Unread, it is told as any first page.
    readBefore: draft.first && page.free && (await import("@/lib/free-page/live").then((live) => live.readBeforeBuying(draft.siteId)).catch(() => false)),
    ...(news === null ? {} : { connected: news.connected, found: news.found }),
    ...(page.page === null ? {} : { page: page.page }),
    ...(page.why === null ? {} : { why: page.why }),
    // SPEC §8: *Read the full page* deep-links to the page's address in the app, the one the calendar opens.
    readHref: readHref(a.draftId),
    held: await siteHold(draft.siteId),
    untimed: waitsItsTurn(draft.scheduledFor ?? null, await overdueDay(draft.siteId, settingsOf(draft.governing), await neverClaimOf(draft.siteId), at)),
    publishesAt: writePublishesAt(telling.publishesAt, account.timeZone),
    ...(telling.stopAction.token !== ""
      ? { stopHref: stopHref(telling.stopAction.token) }
      : {}),
    ...(record === null ? {} : { record }),
    securing,
  });

  const result = await sendEmail({
    kind: "draft-ready",
    to: account.email,
    // The draft and its pair, not its date: a new draft, or a changed window, publish time or time zone, is owed a fresh telling.
    event: `${a.draftId}/${pairKeyOf(draft.governing)}`,
    userId: account.userId,
    firstPage: draft.first,
    subject: mail.subject,
    preheader: mail.preheader,
    preheaderVars: mail.preheaderVars,
    blocks: mail.blocks,
    reason: mail.reason,
  });

  // A switched-off mail must never hold the page it would have announced.
  if (!result.sent && result.reason === "preference-off") {
    await recordTold(a.draftId, telling, draft.governing, at, false);
    // The news it would have brought goes by itself.
    await sendOnboardingMails(draft.siteId, at);
    return { sent: false, reason: "preference-off" };
  }
  if (!result.sent) return { sent: false, reason: result.reason };

  // Recorded only after the send; see the module header. The news first: once the page is told, it would go by itself.
  await news?.told();
  await recordTold(a.draftId, telling, draft.governing, at, true);
  return { sent: true, id: result.id };
}

/** The page and why §7 chose it: two reads of stored evidence, the same the draft screen renders, so mail and screen agree.
 *  No title means not in review, so `null`; a `fix` opportunity cannot reach this mail (§9), so its why-data is `null`. */
async function readPage(
  draftId: string
): Promise<{ page: DraftReadyPage | null; why: DraftReadyWhy | null; free: boolean }> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("title, body_md, opportunity_id, grounded_fact, free:meta->free_page, written:meta->pack->locale->language, sites(language)")
    .eq("id", draftId)
    .limit(1);
  if (error !== null) throw new Error(`sendDraftReadyMail(${draftId}): ${error.message}`);

  const row = data?.[0];
  const title = row?.title ?? null, free = row?.free === true;
  // The page's first lines (SPEC §8), cut as every page mail cuts them: the mail is where a reader decides to open the page.
  const page: DraftReadyPage | null =
    title === null || title === "" ? null : { title: writtenTitle({ ...row, title }), markdown: firstLinesText(row?.body_md ?? "") };

  const opportunityId = row?.opportunity_id ?? null;
  if (opportunityId === null) return { page, why: null, free };

  const choice = await explainChoice(opportunityId);
  if (choice === null) return { page, why: null, free };

  const evidence = choice.evidence;
  // Two of §7's three families carry a search and volume; `fix` carries a barrier and says nothing here.
  if (evidence.family === "fix") return { page, why: null, free };

  // The other fact rows, read off what was stored at choice: who answers today, the site's band, and the grounding page.
  const answered = answeredBy(evidence.target?.engines ?? []);
  const source = writtenFrom(row?.grounded_fact);
  const why: DraftReadyWhy = {
    query: evidence.query,
    volume: evidence.volume,
    ...(answered === undefined ? {} : { answeredBy: copy(answered) }),
    ...(neverSized(evidence)
      ? { chances: copy("band.winnability.unmeasured") }
      : choice.fitBand === null || evidence.target?.topTen?.kind === "unmeasured" ? {} : { chances: copy(BAND_LABELS.winnability[choice.fitBand]) }),
    ...(source === undefined ? {} : { writtenFrom: source }),
  };

  return { page, why, free };
}

/** The page's address in the app, off the deployment's binding as the stop link is. */
function readHref(draftId: string): string {
  return new URL(`/app/draft/${encodeURIComponent(draftId)}`, env.NEXT_PUBLIC_APP_URL).toString();
}

/** SPEC §8: who answers this search today, in one word, from the engines stored on the row (`TargetFacts.engines`).
 *  The customer, somebody else, nobody, or unmeasured (no row). Which, not how many: a count would be a second figure. */
function answeredBy(engines: readonly TargetEngine[]): CopyKey | undefined {
  if (engines.some((engine) => engine.standing === "names_you")) return "mail.draftReady.fact.you";
  if (engines.some((engine) => engine.standing === "names_others")) {
    return "mail.draftReady.fact.others";
  }
  // An engine that answered and named no one is "nobody" too, never "other sites".
  if (engines.length > 0 && engines.every((engine) => engine.standing === "no_answer" || engine.standing === "names_no_one")) {
    return "mail.draftReady.fact.nobody";
  }
  return undefined;
}

/** The grounding passage's address, or `undefined` (no row) where generation recorded none. */
function writtenFrom(groundedFact: unknown): string | undefined {
  const recorded = readRecordedFact(groundedFact);
  const url = recorded?.url ?? "";
  return url === "" ? undefined : url;
}

/** The address to write to, and the zone to write the moment in: the site's, else UTC.
 *  `null` once the customer has left, by deletion or because access ended with no plan running. */
async function recipient(
  siteId: string,
  draftId: string
): Promise<{ email: string; userId: string; timeZone: string} | null> {
  const { data: sites, error: siteError } = await dbAdmin()
    .from("sites")
    .select("id, user_id, timezone")
    .eq("id", siteId)
    .limit(1);
  if (siteError !== null) {
    throw new Error(`sendDraftReadyMail(${draftId}): ${siteError.message}`);
  }
  const site = sites?.[0];
  if (site === undefined) return null;

  const { data: users, error: userError } = await dbAdmin()
    .from("users")
    .select("email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at")
    .eq("id", site.user_id)
    .limit(1);
  if (userError !== null) {
    throw new Error(`sendDraftReadyMail(${draftId}): ${userError.message}`);
  }
  const user = users[0];
  // Asked of the time now: the caller's can be from before the page was written, and so before a refund.
  if (!user || user.deleted_at || hasEnded(user, new Date())) return null;

  return { email: user.email, userId: site.user_id, timeZone: siteZone(site.timezone) };
}
