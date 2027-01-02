// The owner's incident alert and the digest's week. An alert told at once has one shape: the occasion picks the line, and fact rows carry
// closed names only (a registry job id, an attempt, an error class, a boot check, a site), and a day's stopped pages with their
// rule's sentence, for the owner alone. No payload, error message or subject id reaches it, save the checkout id the owner looks a payment up by. Every other occasion is one line of `./digest`.
import { CAPS, SEARCH_READING_WINDOW_D, WEEK_PLAN } from "@/lib/config/constants";
import { formatCount } from "@/lib/presentation/format";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { formatMailLongDay } from "../../blocks/format";
import type { FactRow, ListRow, MailBlock } from "../../blocks/types";
import { measured } from "@/lib/measure/measured";
import { dayEndingOf, type DayEnding } from "@/lib/publish/daily/day-reason";

export interface DayAttempt { topic: string; stopped: string; cents: number }

/** Where a new customer with no first page stands. */
export type FirstPageStep = "not-started" | "running" | "failed" | "capped" | "no-page";

export type OpsIncident =
  // `down`: the job's error-mail claim could not be written, so the database is not answering.
  | { occasion: "job-failed"; jobId: string; attempt: number; errorName: string; down?: true }
  | { occasion: "dead-lettered"; jobId: string; errorName: string; down?: true }
  | { occasion: "boot-refused"; check: string; errorName: string }
  // A sign-in link was not issued or not accepted by the mail vendor, so a customer cannot get in.
  | { occasion: "sign-in-unsent"; cause: "no_link" | "mail" }
  // A completed payment had no account until the backstop ran. `cause` is `webhook` where only the webhook failed; `open`, whether it has one now, finished or not.
  | { occasion: "payment-unprovisioned"; checkoutId: string; cause: string; open: boolean }
  // A customer's bank took a payment back. `dueBy`, an instant, is Stripe's deadline for an answer, or `null` where it gives none.
  | { occasion: "payment-dispute"; disputeId: string; dueBy: string | null }
  // Money a person must look at: a second payment for a running plan, or a refund or dispute no subscription was found for.
  | { occasion: "refund-by-hand"; customerId: string; because: "second-payment" | "shared-website" | "unmatched"; subscription?: string; website?: string }
  // A customer's own name was not renewed, or may renew on our card, and a person must act before `expires`. Owner-only, so the name is given.
  | { occasion: "name-renewal"; name: string; expires: string; because: "card" | "price" | "refunded" | "unclear" | "auto-renew" | "last-week" }
  // A customer's paid name was not bought, or we must look at it. Owner-only, so the name is given and nothing of its owner.
  | { occasion: "name-order"; name: string; because: "failed" | "unclear" | "ours" | "contact" | "details" | "homepage" | "payment" | "day-limit" | "site" | "unconfirmed"; why?: string }
  // A model or data vendor refused a paid call for lack of credit.
  | { occasion: "vendor-credit"; vendor: string }
  // No error: the market was read and was too small. The scan's tier, never the domain.
  | { occasion: "market-too-small"; tier: string }
  // No error: a scheduled job has not run for twice its interval. Job id, last run and interval in minutes.
  | { occasion: "job-stale"; jobId: string; lastRunAt: string; intervalMinutes: number }
  // No error: a paying site's publish time passed with no page. Owner-only, so the site is named; the reason is its `draft_days` code. `waiting`: the title of the page written for the day and not out.
  // A stall told in the same hour rides the same mail; `attempts`, each page the day wrote and the rule that stopped it, with its cost.
  | { occasion: "no-draft-at-publish"; domain: string; date: string; reason: string; waiting?: string; attempts?: readonly DayAttempt[]; stalled?: { lastDelivered: string; days: number } }
  // No error: a paying customer finished setup hours ago and no page is written. Owner-only, so the site is named; `code` is the stage, stop or `draft_days` reason stored for the step.
  | { occasion: "no-first-page"; domain: string; step: FirstPageStep; code: string }
  // No error: an autopilot site has gone twice its cadence with no page. Owner-only, so the site is named.
  | { occasion: "autopilot-stalled"; domain: string; lastDelivered: string; days: number }
  // No error: a customer's record is right, and its secure connection has not finished in a day. Owner-only, so the host is named.
  | { occasion: "address-securing"; host: string }
  // No error: a price on a site ends and its pages are not ready (`day`, its last), or the pages giving it could not be read or do not say which price follows (`day`, that pass's).
  // `unclear`: each sentence of the site (`at`, its page) that leaves the price after `was` open, with the live pages it leaves; `urls`, the others. Owner-only, so the site is named.
  | { occasion: "price-ending"; domain: string; cause: "not-ready" | "unread" | "unclear"; day: string; urls: readonly string[]; unclear?: readonly { sentence: string; at: string; was: readonly string[]; urls: readonly string[] }[] }
  // No error: a Google result bought on the normal queue read as nothing. `wrapped`: its links are Google redirects; `empty`: no result where the last read had some.
  | { occasion: "serp-unreadable"; cause: "wrapped" | "empty" }
  // No error: DataForSEO credit runs out within a week. Days left is null where last week's spend was not measured.
  | { occasion: "vendor-low"; balanceCents: number; daysLeft: number | null }
  // No error: a paying account's address bounced or complained, and its follow-up mail stopped, or it asked to sign in while stopped. Owner-only, so each paying site is named.
  | { occasion: "mail-stopped"; domains: readonly string[]; cause: "bounced" | "complained" | "sign-in-blocked" }
  // No error: a page's window closed and its page-ready mail never left, and why.
  | { occasion: "mail-unsent"; draftId: string; reason: string }
  // No error: a weekly step ran again after its attempt died, and what that attempt spent.
  | { occasion: "step-retried"; step: string; attempt: number; cents: number }
  // No error: a weekly pass ended without a week, so it was released and the next pass retakes it; its week and why.
  | { occasion: "weekly-failed"; weekStart: string; reason: "failed" | "market_unanswered" }
  // No error: a pass's hot step, the stories its news read held (`null`: none read), the events judged, the titles offered, or why none was.
  | { occasion: "hot"; stories: number | null; events: number; offered: readonly string[]; because: string | null };

/** The occasions told at once: a page failed to publish, a payment or sign-in path is down, an address is stuck on us, a price ends on pages not ready for it, money or credit needs a person. */
export type AtOnce = Extract<OpsIncident, { occasion: "job-failed" | "dead-lettered" | "boot-refused" | "sign-in-unsent" | "payment-unprovisioned" | "no-draft-at-publish" | "no-first-page" | "autopilot-stalled" | "job-stale" | "address-securing" | "price-ending" | "payment-dispute" | "refund-by-hand" | "name-renewal" | "name-order" | "vendor-credit" }>;

/** One weekly read of the market, the promise, visits, changes and cost, a section of the first digest after the week has ended.
 *  Each paying site's daily promise: last week's days kept, missed with their reason, the standard met, and the coming week's
 *  researched supply (`null`: not measured). Owner-only, so the site is named. */
export interface MarketWeek {
  weekStart: string;
  scanIds: readonly string[];
  promise?: {
    weekStart: string;
    sites: readonly {
      domain: string;
      kept: number;
      days: number;
      stopped: number;
      unrecorded: number;
      missed: readonly { date: string; reason: string }[];
      standard: { met: number; of: number } | null;
      supply: { researched: number; spares: number; uncovered: number; queued: number; short: number } | null;
      low: boolean;
    }[];
  };
  // The week's measured sites whose Monday mail did not go out, each with its stored reason.
  unmailed?: readonly { domain: string; reason: string }[];
  // Each paying hosted site's visits by source over the week (`null`: not measured) and its live pages' Search Console clicks.
  visits?: { weekStart: string; sites: readonly { domain: string; visits: readonly { source: string; visits: number }[] | null; clicks: number | null }[] };
  // Each site's market changes its week's pass recorded, and how many of them that week's drafts use.
  changes?: { weekStart: string; sites: readonly { domain: string; recorded: number; used: number }[] };
  // What the week cost: per site a measurement and a page, then the free first pages, then the ledger total, in cents.
  costs?: {
    weekStart: string;
    sites: readonly {
      domain: string;
      measurements: { count: number; cents: number };
      pages: { count: number; cents: number };
    }[];
    freeFirstPages: { count: number; cents: number };
    totalCents: number | null;
    // The week's Google SERP reads, how many timed out, and what those were billed.
    serp?: { reads: number; timeouts: number; wastedCents: number } | null;
    // The sources billed over `over` times their estimate, over only
    // the rows the vendor priced.
    drift?: { over: number; sources: readonly { source: string; billedCents: number; estimatedCents: number }[] } | null;
  };
  // Days with no page that were not mailed, because a later page was going out, each with its `draft_days` reason.
  untold?: readonly { domain: string; date: string; reason: string }[];
  // Passes a health check failed, each with the check and what it found.
  unhealthy?: readonly {
    scanId: string;
    domain: string;
    failing: readonly { check: string; detail: string }[];
  }[];
  // Each site's live hosted pages that fell in Google, of `shown` it shows: impressions in an average week before and last week, and the day the page last changed.
  fell?: readonly { domain: string; shown: number; pages: readonly { url: string; before: number; now: number; changed: string }[] }[];
  // Live hosted pages still not in Google a week after going live, those Google read and left out first.
  uncrawled?: readonly { url: string; state: "left-out" | "found" | "unknown"; published: string }[];
}

const SUBJECT = "mail.ops.incident.subject" satisfies CopyKey;
const HEADING = "mail.ops.incident.heading" satisfies CopyKey;
const PROMISE_WEEK = "ops.promise.week" satisfies CopyKey;
const MISSED = "ops.promise.missed" satisfies CopyKey;
const UNRESEARCHED = "ops.promise.unresearched" satisfies CopyKey;
const COSTS_WEEK = "mail.ops.incident.costs-week" satisfies CopyKey;
const HEALTH_WEEK = "mail.ops.incident.health-week" satisfies CopyKey;
const UNTOLD_WEEK = "mail.ops.incident.untold-days-week" satisfies CopyKey;
const DRIFT_WEEK = "ops.cost-drift.week" satisfies CopyKey;
const FELL_WEEK = "ops.fell.week" satisfies CopyKey;
const UNCRAWLED_WEEK = "ops.uncrawled.week" satisfies CopyKey;
const UNCRAWLED_LINE = "ops.uncrawled.line" satisfies CopyKey;
const UNCRAWLED_DETAIL = "ops.uncrawled.detail" satisfies CopyKey;
const UNMAILED_WEEK = "ops.unmailed.week" satisfies CopyKey;
const VISITS_WEEK = "ops.visits.week" satisfies CopyKey;
const VISITS_SOURCE = "ops.visits.source" satisfies CopyKey;
const CHANGES_WEEK = "ops.changes.week" satisfies CopyKey;
const TOO_SMALL_WEEK = "mail.ops.incident.market-too-small-week" satisfies CopyKey;

const BODY: Readonly<Record<Exclude<AtOnce["occasion"], "payment-unprovisioned" | "price-ending" | "refund-by-hand" | "name-renewal" | "name-order">, CopyKey>> = Object.freeze({
  "job-failed": "mail.ops.incident.job-failed",
  "dead-lettered": "mail.ops.incident.dead-lettered",
  "boot-refused": "mail.ops.incident.boot-refused",
  "sign-in-unsent": "mail.ops.incident.sign-in-unsent",
  "no-draft-at-publish": "mail.ops.incident.no-draft-at-publish",
  "no-first-page": "mail.ops.incident.no-first-page",
  "autopilot-stalled": "mail.ops.incident.autopilot-stalled",
  "job-stale": "mail.ops.incident.job-stale",
  "address-securing": "mail.ops.incident.address-securing",
  "payment-dispute": "mail.ops.incident.payment-dispute",
  "vendor-credit": "mail.ops.incident.vendor-credit",
});

/** A stopped page's sentence on one line, cut where a mail row stops being readable. */
const SENTENCE_MAX = 240;
function sentenceValue(sentence: string): string {
  const line = sentence.replace(/\s+/g, " ").trim();
  return line.length <= SENTENCE_MAX ? line : `${line.slice(0, SENTENCE_MAX - 1)}…`;
}

/** A recorded domain, or `unknown`: a host name and nothing else. */
export function closedDomain(value: string): string {
  return /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i.test(value) ? value : "unknown";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A scan or site id is a UUID (which `closedName` refuses when it starts with a digit); anything else is `unknown`. */
export function closedId(value: string): string {
  return UUID_RE.test(value) ? value : "unknown";
}

/** A class name is letters, digits and underscores; anything else could be a message, so it is `Error`. */
export function closedName(value: string): string {
  return /^[A-Za-z][A-Za-z0-9_/-]{0,63}$/.test(value) ? value : "Error";
}

/** A week is a stored calendar date; anything else is written `unknown`. */
function closedDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "unknown";
}

/** A stored date in words, `21 December`, or `unknown`. */
function spokenDate(value: string): string {
  const at = new Date(`${value}T00:00:00Z`);
  return closedDate(value) === "unknown" || Number.isNaN(at.getTime()) ? "unknown" : formatMailLongDay(value);
}

/** A page address on one line, or `unknown`. */
function closedUrl(value: string): string {
  return /^https?:\/\/[^\s]{1,2000}$/.test(value) ? value : "unknown";
}

/** An id as Stripe writes one, or `unknown`. */
function closedStripeId(value: string): string {
  return /^[a-z]{2,4}_\w{1,250}$/.test(value) ? value : "unknown";
}

/** An instant to the minute in UTC, or `unknown`. */
function closedInstant(value: string): string {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? "unknown" : `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function factsOf(incident: AtOnce): FactRow[] {
  switch (incident.occasion) {
    case "no-draft-at-publish":
      return [
        { label: "mail.ops.incident.fact.site", value: closedDomain(incident.domain) },
        { label: "mail.ops.incident.fact.date", value: closedDate(incident.date) },
        ...(incident.waiting === undefined ? [] : [{ label: "ops.uncrawled.fact.page", value: sentenceValue(incident.waiting || "untitled") } as const]),
        // The attempts name their own pages, so the cause keeps the chain's codes and the date's spend of its cap.
        { label: "mail.ops.incident.fact.cause", value: `${closedReason(incident.reason.replace(/;(?:topic|draft):[0-9a-f-]+|[0-9a-f-]{36}=/g, ""))}${incident.attempts?.length ? ` · ${count(incident.attempts.reduce((sum, t) => sum + t.cents, 0))}¢ of ${CAPS.DRAFT_C}¢` : ""}` },
        ...(incident.attempts ?? []).map((t): FactRow => ({ label: "mail.ops.incident.fact.attempt", value: sentenceValue(`${t.topic || "untitled"} — ${t.stopped} (${count(t.cents)}¢)`) })),
        ...(incident.stalled === undefined ? [] : stallFacts(incident.stalled)),
      ];
    case "no-first-page":
      return [
        { label: "mail.ops.incident.fact.site", value: closedDomain(incident.domain) },
        { label: "mail.ops.incident.fact.step", value: copy(`ops.first-page.${incident.step}`) },
        { label: "mail.ops.incident.fact.cause", value: closedReason(incident.code.replace(/;(?:topic|draft):[0-9a-f-]+|[0-9a-f-]{36}=/g, "")) },
      ];
    case "autopilot-stalled":
      return [{ label: "mail.ops.incident.fact.site", value: closedDomain(incident.domain) }, ...stallFacts(incident)];
    case "address-securing":
      return [{ label: "mail.ops.incident.fact.site", value: closedDomain(incident.host) }];
    case "price-ending":
      return [
        { label: "mail.ops.incident.fact.site", value: closedDomain(incident.domain) },
        ...(incident.cause === "not-ready" ? [{ label: "mail.ops.incident.fact.price-ends", value: closedDate(incident.day) } as const] : []),
        ...incident.urls.map((url): FactRow => ({ label: "ops.uncrawled.fact.page", value: closedUrl(url) })),
        ...(incident.unclear ?? []).flatMap((one): FactRow[] => [
          { label: "mail.ops.incident.fact.unclear", value: sentenceValue(one.sentence) },
          { label: "mail.ops.incident.fact.unclear-at", value: closedUrl(one.at) },
          { label: "mail.ops.incident.fact.old-price", value: sentenceValue(one.was.join(" / ")) },
          ...one.urls.map((url): FactRow => ({ label: "ops.uncrawled.fact.page", value: closedUrl(url) })),
        ]),
      ];
    case "job-stale":
      return [
        { label: "mail.ops.incident.fact.job", value: closedName(incident.jobId) },
        { label: "mail.ops.incident.fact.last-run", value: closedInstant(incident.lastRunAt) },
        { label: "mail.ops.incident.fact.interval", value: count(incident.intervalMinutes) },
      ];
    case "sign-in-unsent":
      return [{ label: "mail.ops.incident.fact.cause", value: closedName(incident.cause) }];
    case "payment-unprovisioned":
      return [
        { label: "mail.ops.incident.fact.checkout", value: closedStripeId(incident.checkoutId) },
        { label: "mail.ops.incident.fact.cause", value: closedName(incident.cause) },
      ];
    case "payment-dispute":
      return [
        { label: "mail.ops.incident.fact.dispute", value: closedStripeId(incident.disputeId) },
        { label: "mail.ops.incident.fact.answer-by", value: closedInstant(incident.dueBy ?? "") },
      ];
    case "refund-by-hand":
      return [
        { label: "mail.ops.incident.fact.customer", value: closedStripeId(incident.customerId) },
        ...(incident.website === undefined ? [] : [{ label: "mail.ops.incident.fact.site", value: closedDomain(incident.website) } as const]),
        ...(incident.subscription === undefined ? [] : [{ label: "mail.ops.incident.fact.second-subscription", value: incident.subscription } as const]),
      ];
    case "name-renewal":
      return [
        { label: "mail.ops.incident.fact.name", value: closedDomain(incident.name) },
        { label: "mail.ops.incident.fact.expires", value: closedDate(incident.expires) },
      ];
    case "name-order":
      return [
        { label: "mail.ops.incident.fact.name", value: closedDomain(incident.name) },
        ...(incident.why === undefined ? [] : [{ label: "mail.ops.incident.fact.cause", value: closedReason(incident.why) } as const]),
      ];
    case "vendor-credit":
      return [{ label: "mail.ops.incident.fact.vendor", value: closedName(incident.vendor) }];
    case "job-failed":
      return [
        { label: "mail.ops.incident.fact.job", value: closedName(incident.jobId) },
        // Zero-indexed on the platform; written one-indexed, as a person counts.
        { label: "mail.ops.incident.fact.attempt", value: String(Math.max(0, Math.trunc(incident.attempt)) + 1) },
        { label: "mail.ops.incident.fact.error", value: closedName(incident.errorName) },
      ];
    case "dead-lettered":
      return [{ label: "mail.ops.incident.fact.job", value: closedName(incident.jobId) }, { label: "mail.ops.incident.fact.error", value: closedName(incident.errorName) }];
    case "boot-refused":
      return [{ label: "mail.ops.incident.fact.check", value: closedName(incident.check) }, { label: "mail.ops.incident.fact.error", value: closedName(incident.errorName) }];
  }
}

/** A `draft_days` reason code, its separators kept. */
function closedReason(reason: string): string {
  return closedName(reason.replace(/[^A-Za-z0-9_/-]/g, "/").slice(0, 64));
}

const ENDED: Readonly<Record<DayEnding, CopyKey>> = Object.freeze({
  unsupported: "ops.ended.unsupported",
  harm: "ops.ended.harm",
  cap: "ops.ended.cap",
  "not-connected": "ops.ended.not-connected",
  "none-left": "ops.ended.none-left",
  fault: "ops.ended.fault",
  stopped: "ops.ended.stopped",
  "after-first": "ops.ended.after-first",
  "setup-day": "ops.ended.setup-day",
});

/** A day's stored `outcome:reason` in words. */
function endedAs(stored: string): string {
  const [outcome = "", ...reason] = stored.split(":");
  return copy(outcome === "drafted" ? "ops.ended.drafted" : ENDED[dayEndingOf(outcome, reason.join(":"))]);
}

/** What Google says of a page it does not show, in plain words. */
const OUT_OF_GOOGLE = Object.freeze({ "left-out": "ops.uncrawled.left-out", found: "ops.uncrawled.found", unknown: "ops.uncrawled.unknown" } as const satisfies Record<string, CopyKey>);

/** Why a site's Monday mail did not go out, by its stored reason. */
const UNMAILED: Readonly<Record<string, CopyKey>> = Object.freeze({
  "no-account": "ops.unmailed.no-account",
  "access-ended": "ops.unmailed.access-ended",
  "switched-off": "ops.unmailed.switched-off",
  "not-sent-yet": "ops.unmailed.not-sent-yet",
  "not-composable": "ops.unmailed.mail-failed",
  "mail-failed": "ops.unmailed.mail-failed",
});

function stallFacts(stalled: { lastDelivered: string; days: number }): FactRow[] {
  return [
    { label: "mail.ops.incident.fact.last-delivered", value: closedDate(stalled.lastDelivered) },
    { label: "mail.ops.incident.fact.days-without", value: count(stalled.days) },
  ];
}

export function count(value: number): string {
  return String(Math.max(0, Math.trunc(value)));
}

/** Ledger cents to one decimal: the cheapest vendor rows cost a fraction. */
function money(cents: number): string {
  return `${(Number.isFinite(cents) && cents > 0 ? cents : 0).toFixed(1)}¢`;
}

/** The average cost of one and how many there were: `36.2¢ × 2`. */
function each(line: { count: number; cents: number }): string {
  return `${money(line.count > 0 ? line.cents / line.count : 0)} × ${count(line.count)}`;
}

type WeekCosts = NonNullable<MarketWeek["costs"]>;

function costFacts(costs: WeekCosts): FactRow[] {
  return [
    { label: "mail.ops.incident.fact.week", value: spokenDate(costs.weekStart) },
    ...costs.sites.flatMap((site): FactRow[] => [
      { label: "mail.ops.incident.fact.site", value: closedDomain(site.domain) },
      ...(site.measurements.count > 0 ? [{ label: "mail.ops.incident.fact.cost-measurement", value: each(site.measurements) } as const] : []),
      ...(site.pages.count > 0 ? [{ label: "mail.ops.incident.fact.cost-page", value: each(site.pages) } as const] : []),
      { label: "mail.ops.incident.fact.cost-site", value: money(site.measurements.cents + site.pages.cents) },
    ]),
    { label: "mail.ops.incident.fact.cost-free-first-pages", value: `${money(costs.freeFirstPages.cents)} × ${count(costs.freeFirstPages.count)}` },
    ...(costs.totalCents === null ? [] : [{ label: "mail.ops.incident.fact.cost-total", value: money(costs.totalCents) } as const]),
    ...(costs.serp === undefined || costs.serp === null || costs.serp.reads <= 0
      ? []
      : ([
          {
            label: "mail.ops.incident.fact.serp-timeouts",
            value: `${Math.round((costs.serp.timeouts / costs.serp.reads) * 100)}% (${count(costs.serp.timeouts)} / ${count(costs.serp.reads)})`,
          },
          { label: "mail.ops.incident.fact.serp-timeout-cost", value: money(costs.serp.wastedCents) },
        ] as const)),
  ];
}

function driftFacts(drift: NonNullable<WeekCosts["drift"]>): FactRow[] {
  return drift.sources.flatMap((line): FactRow[] => [
    { label: "ops.cost-drift.fact.source", value: closedName(line.source) },
    { label: "ops.cost-drift.fact.billed", value: money(line.billedCents) },
    { label: "ops.cost-drift.fact.estimated", value: money(line.estimatedCents) },
    ...(line.estimatedCents > 0 ? [{ label: "ops.cost-drift.fact.ratio", value: `${(line.billedCents / line.estimatedCents).toFixed(2)}×` } as const] : []),
  ]);
}

type PromiseSite = NonNullable<MarketWeek["promise"]>["sites"][number];

/** One site's promise line, its missed dates and its unresearched committed days under it. */
function promiseRow(site: PromiseSite): ListRow {
  const unmeasured = copy("ops.promise.not-measured");
  const { supply } = site;
  const kept = { n: count(site.kept), total: count(site.days) };
  return {
    label: "ops.promise.line",
    vars: {
      domain: closedDomain(site.domain),
      kept: site.unrecorded > 0 ? copy("ops.promise.of-unrecorded", { ...kept, unrecorded: count(site.unrecorded) }) : copy("ops.promise.of", kept),
      stopped: count(site.stopped),
      met: site.standard === null ? unmeasured : copy("ops.promise.of", { n: count(site.standard.met), total: count(site.standard.of) }),
      supply:
        supply === null
          ? unmeasured
          : copy("ops.promise.supply", { researched: count(supply.researched), rows: count(WEEK_PLAN.days + WEEK_PLAN.spares), spares: count(supply.spares), sparesOf: count(WEEK_PLAN.spares), uncovered: count(supply.uncovered) }),
    },
    detail: [
      ...site.missed.map((day) => ({ text: MISSED, vars: { date: spokenDate(day.date), reason: endedAs(day.reason) } }) as const),
      ...(supply !== null && supply.queued + supply.short > 0 ? [{ text: UNRESEARCHED, vars: { queued: count(supply.queued), short: count(supply.short) } } as const] : []),
    ],
  };
}

type VisitsSite = NonNullable<MarketWeek["visits"]>["sites"][number];

/** One site's Google and AI visits and clicks, every other source it was visited from under it. */
function visitsRow(site: VisitsSite): ListRow {
  const unmeasured = copy("ops.promise.not-measured");
  const of = (source: string) => site.visits?.find((line) => line.source === source)?.visits;
  const figure = (n: number | undefined | null) => (n === undefined || n === null ? unmeasured : count(n));
  return {
    label: "ops.visits.line",
    vars: { domain: closedDomain(site.domain), google: figure(of("google")), ai: figure(of("ai")), clicks: figure(site.clicks), days: SEARCH_READING_WINDOW_D },
    detail: (site.visits ?? []).filter((line) => line.source !== "google" && line.source !== "ai").map((line) => ({ text: VISITS_SOURCE, vars: { source: closedName(line.source), n: count(line.visits) } }) as const),
  };
}

/** The week's section: each part drawn only where it has something to say. */
export function weekBlocks(incident: MarketWeek): MailBlock[] {
  const blocks: MailBlock[] = [];
  if (incident.scanIds.length > 0) {
    blocks.push({ block: "paragraph", text: TOO_SMALL_WEEK }, {
      block: "facts",
      items: [
        { label: "mail.ops.incident.fact.week", value: spokenDate(incident.weekStart) },
        ...incident.scanIds.map((id) => ({ label: "mail.ops.incident.fact.scan", value: closedId(id) }) as const),
      ],
    });
  }
  if (incident.promise !== undefined) {
    const { sites, weekStart } = incident.promise;
    blocks.push({ block: "paragraph", text: PROMISE_WEEK, vars: { week: spokenDate(weekStart), spares: WEEK_PLAN.spares } });
    for (const [label, group] of [["ops.promise.low", sites.filter((site) => site.low)], ["ops.promise.held", sites.filter((site) => !site.low)]] as const) {
      if (group.length > 0) blocks.push({ block: "list", label, items: measured(group.map(promiseRow), new Date(`${closedDate(weekStart)}T00:00:00Z`)), emptyLine: "ops.promise.not-measured" });
    }
  }
  if (incident.unmailed !== undefined) {
    const rows = incident.unmailed.map((site): ListRow => ({ label: "ops.unmailed.line", vars: { domain: closedDomain(site.domain), reason: copy(UNMAILED[site.reason] ?? UNMAILED["mail-failed"]!) } }));
    blocks.push({ block: "paragraph", text: UNMAILED_WEEK, vars: { week: spokenDate(incident.weekStart) } }, { block: "list", items: measured(rows, new Date(`${closedDate(incident.weekStart)}T00:00:00Z`)), emptyLine: "ops.promise.not-measured" });
  }
  if (incident.visits !== undefined) {
    blocks.push({ block: "paragraph", text: VISITS_WEEK, vars: { week: spokenDate(incident.visits.weekStart) } }, { block: "list", items: measured(incident.visits.sites.map(visitsRow), new Date(`${closedDate(incident.visits.weekStart)}T00:00:00Z`)), emptyLine: "ops.promise.not-measured" });
  }
  if (incident.changes !== undefined) {
    const rows = incident.changes.sites.map((site): ListRow => ({ label: "ops.changes.line", vars: { domain: closedDomain(site.domain), recorded: count(site.recorded), used: count(site.used) } }));
    blocks.push({ block: "paragraph", text: CHANGES_WEEK, vars: { week: spokenDate(incident.changes.weekStart) } }, { block: "list", items: measured(rows, new Date(`${closedDate(incident.changes.weekStart)}T00:00:00Z`)), emptyLine: "ops.promise.not-measured" });
  }
  if (incident.untold !== undefined) {
    blocks.push(
      { block: "paragraph", text: UNTOLD_WEEK },
      {
        block: "facts",
        items: incident.untold.flatMap((day): FactRow[] => [
          { label: "mail.ops.incident.fact.site", value: closedDomain(day.domain) },
          { label: "mail.ops.incident.fact.date", value: spokenDate(day.date) },
          { label: "mail.ops.incident.fact.cause", value: endedAs(day.reason) },
        ]),
      }
    );
  }
  if (incident.unhealthy !== undefined) {
    blocks.push(
      { block: "paragraph", text: HEALTH_WEEK },
      {
        block: "facts",
        items: incident.unhealthy.flatMap((pass): FactRow[] => [
          { label: "mail.ops.incident.fact.site", value: closedDomain(pass.domain) },
          { label: "mail.ops.incident.fact.scan", value: closedId(pass.scanId) },
          ...pass.failing.map(
            (failed): FactRow => ({ label: "mail.ops.incident.fact.health-check", value: `${closedName(failed.check)}: ${sentenceValue(failed.detail)}` })
          ),
        ]),
      }
    );
  }
  if (incident.fell !== undefined) {
    blocks.push(
      { block: "paragraph", text: FELL_WEEK },
      {
        block: "facts",
        items: incident.fell.flatMap((site): FactRow[] => [
          { label: "mail.ops.incident.fact.site", value: closedDomain(site.domain) },
          { label: "ops.fell.fact.site", value: copy("ops.fell.of", { fell: count(site.pages.length), shown: count(site.shown) }) },
          ...site.pages.flatMap((page): FactRow[] => [
            { label: "ops.uncrawled.fact.page", value: closedUrl(page.url) },
            { label: "ops.fell.fact.before", value: formatCount(page.before) },
            { label: "ops.fell.fact.now", value: formatCount(page.now) },
            { label: "ops.fell.fact.changed", value: spokenDate(page.changed) },
          ]),
        ]),
      }
    );
  }
  if (incident.uncrawled !== undefined) {
    const rows = incident.uncrawled.map((page): ListRow => ({ label: UNCRAWLED_LINE, vars: { page: closedUrl(page.url) }, detail: [{ text: UNCRAWLED_DETAIL, vars: { state: copy(OUT_OF_GOOGLE[page.state]), published: spokenDate(page.published) } }] }));
    blocks.push({ block: "paragraph", text: UNCRAWLED_WEEK }, { block: "list", items: measured(rows, new Date(`${closedDate(incident.weekStart)}T00:00:00Z`)), emptyLine: "ops.promise.not-measured" });
  }
  if (incident.costs !== undefined) {
    blocks.push({ block: "paragraph", text: COSTS_WEEK }, { block: "facts", items: costFacts(incident.costs) });
    const drift = incident.costs.drift;
    if (drift !== undefined && drift !== null && drift.sources.length > 0) {
      blocks.push({ block: "paragraph", text: DRIFT_WEEK, vars: { over: `${drift.over}` } }, { block: "facts", items: driftFacts(drift) });
    }
  }
  return blocks;
}

function bodyOf(incident: AtOnce): CopyKey {
  if (incident.occasion === "refund-by-hand") return `mail.ops.incident.refund-by-hand.${incident.because}`;
  if (incident.occasion === "name-renewal") return `mail.ops.incident.name-renewal.${incident.because}`;
  if (incident.occasion === "name-order") return `mail.ops.incident.name-order.${incident.because}`;
  if (incident.occasion === "price-ending") return `mail.ops.incident.price-ending.${incident.cause}`;
  if (incident.occasion === "no-draft-at-publish" && incident.waiting !== undefined) return "mail.ops.incident.page-waiting";
  if (incident.occasion !== "payment-unprovisioned") return BODY[incident.occasion];
  if (!incident.open) return "mail.ops.incident.payment-unprovisioned.closed";
  return incident.cause === "unfinished" ? "mail.ops.incident.payment-unprovisioned.unfinished" : "mail.ops.incident.payment-unprovisioned.opened";
}

function subjectOf(incident: AtOnce): CopyKey {
  if (incident.occasion === "payment-unprovisioned") return "mail.ops.incident.subject.payment";
  if (incident.occasion === "payment-dispute" || incident.occasion === "refund-by-hand" || incident.occasion === "name-renewal" || incident.occasion === "name-order" || incident.occasion === "vendor-credit" || incident.occasion === "price-ending") return `mail.ops.incident.subject.${incident.occasion}`;
  return "down" in incident && incident.down ? "mail.ops.incident.subject.down" : SUBJECT;
}

export function buildIncidentAlert(incident: AtOnce): { subject: CopyKey; blocks: readonly MailBlock[] } {
  return {
    subject: subjectOf(incident),
    blocks: [
      { block: "heading", text: HEADING },
      { block: "paragraph", text: bodyOf(incident) },
      { block: "facts", items: factsOf(incident) },
    ],
  };
}
