// Every kind the product sends, composed from fixtures (issues #376, #339).
// tests/mail/preview/kinds.ts
//
// One place that builds them, so a preview and a test look at the same
// mails. The seven UI-SPEC S20 draws come first and all seven compose
// (issue #388), and the switch below is
// exhaustive over `PREVIEW_KINDS`, so a kind cannot join the list without a
// fixture. SPEC §8's five retention mails and the four kinds the set does
// not draw follow, at the foot of the file.
//
// **This is what `npm run mail:samples` renders through** (issue #339). That
// script needs a renderer taking no database, no vendor and no clock, and
// this is it: every fixture below is a literal and `composeMail` is pure.
//
// The fixtures are the set's own figures where the set states them — 62 ·
// Hard to find, 0 of 12 on the report, and the digest's ▲8, ▲1 and
// its two judged pages — because a preview that showed different numbers
// from the screen it is checked against would be checking nothing.
import { measured } from "../../../src/lib/measure/measured";
import type { ReactNode } from "react";
import type { MailKind } from "../../../src/lib/mail/kinds";
import type { ComposedMail, ComposeInput } from "../../../src/lib/mail/shell/compose";
import type {
  DraftReadyPage,
  TellableTelling,
} from "../../../src/lib/mail/templates/draft-ready";
import type { Tile } from "../../../src/lib/measure/results";
import type { WeeklyDid, WeeklyNeedsYou } from "../../../src/lib/mail/templates/weekly";
import type { NoteFacts } from "../../../src/lib/mail/templates/nurture";
import { COPY, type CopyKey } from "../../../src/lib/presentation/copy";
import type { PublishedTelling } from "../../../src/lib/publish/verify/telling";

const AT = new Date("2026-09-08T07:00:00.000Z");
/** A selling note's day inside the launch, so its day count is a real one. */
const SELLING_AT = new Date("2026-12-09T10:00:00.000Z");
const APP = "https://reachkit.example";

/** A composed fixture, plus the React Email document it was rendered from
 *  (#934). The document is what `emails/` hands the preview server, so the
 *  mail the owner opens in a browser is the mail these assertions ran
 *  against — the same argument `scripts/mail-samples.mjs` makes for the
 *  files it writes. */
export type PreviewMail = ComposedMail & { document: ReactNode };

/** `composeMail()` with the document kept. Returned as a function so every
 *  fixture below reads exactly as it did before: one `composeMail({...})`
 *  call per kind, and no second place a preview could be composed
 *  differently from a send. */
async function composer(): Promise<(input: ComposeInput) => Promise<PreviewMail>> {
  const { composeMailParts } = await import("../../../src/lib/mail/shell/compose");
  const { renderMailHtml } = await import("../../../src/lib/mail/shell/render");
  return async (input) => {
    const parts = composeMailParts(input);
    return { ...parts, html: await renderMailHtml(parts.document) };
  };
}

/** The autopilot arm of the draft-ready telling: a page with a window in
 *  which to stop it, which is the arm S20 draws. */
const PREVIEW_TELLING = {
  kind: "interval",
  copy: "mail.draftReady.autopilotWindow",
  publishesAt: AT,
  destination: null,
  stopAction: { token: "preview" },
} as unknown as TellableTelling;

const PREVIEW_PAGE: DraftReadyPage = {
  title: "How to Choose Onboarding Software",
  markdown:
    "Pick the tool your team will actually open on day one: the one that fits how you " +
    "already work, not the one with the longest feature list.\n\n" +
    "The three that matter are what it costs per seat, whether it can be set up without " +
    "an implementation project, and what happens to your data when you leave.",
};

/** #933's fact block, as the board draws it: the search, who answers it
 *  today, the band this site was given for it, and the page the grounded
 *  passage was read from. */
const PREVIEW_WHY = {
  query: "onboarding software for small teams",
  volume: { kind: "measured" as const, value: 1900, at: AT },
  answeredBy: "other sites",
  chances: "Good",
  writtenFrom: "https://example.com/pricing",
};

/** The zone the `published` mail states its check in (REQ-062 c2) — the
 *  one the `published` suites use, so both read one time. */
const PREVIEW_ZONE = "America/New_York";

/** One picture of all three: a check that passed, one that failed, and one that could not run, which has no row. */
const PUBLISHED_TELLING: PublishedTelling = {
  publicationId: "preview",
  siteId: "preview-site",
  liveUrl: "https://example.com/how-to-choose-onboarding-software",
  result: {
    outcome: "found",
    checkedAt: AT,
    checks: {
      reachable: { kind: "measured", value: true, at: AT },
      indexable: { kind: "measured", value: false, at: AT },
      sitemap: { kind: "unmeasured", reason: "undeterminable", at: AT },
      aiReadable: { kind: "measured", value: true, at: AT },
    },
  },
  failed: ["indexable"],
  siteCondition: null,
  copy: "mail.published.verified",
};

/** The board's sample week: Monday to Sunday from the Monday it is sent, the
 *  first three written out with why, and the publish time Plan states. */
const WEEK_DAYS = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"];
const WEEKLY_CALENDAR = { today: WEEK_DAYS[0]!, time: "4:00 PM", planHref: `${APP}/app/calendar` };
const WEEKLY_NEXT = [
  ["emergency plumber austin", "calendar.reason.ai-gap"],
  ["toilet repair austin", "calendar.reason.linked-by-ai"],
  ["slab leak repair cost austin", "calendar.reason.asked"],
  ["water heater installation austin", null],
  ["drain cleaning austin", null],
  ["sewer line repair cost austin", null],
  ["gas leak plumber austin", null],
].map(([targetQuery, why], i) => ({
  targetQuery: targetQuery as string,
  day: WEEK_DAYS[i]!,
  ...(why === null ? {} : { why: COPY[why as CopyKey] }),
  stopHref: `${APP}/veto/preview-${i}`,
  editHref: `${APP}/app/calendar`,
}));

/** Where a `toggle` kind's stop control points: its own signed unsubscribe
 *  page — never the address-wide opt-out. */
const UNSUBSCRIBE = {
  href: `${APP}/unsubscribe/preview-token`,
  oneClickHref: `${APP}/api/unsubscribe/preview-token`,
  mechanism: "unsubscribe",
} as const;

/** The Monday mail's other two footer links. */
const WEEKLY_FOOTER = [
  { label: "mail.weekly.footer.pause", href: `${APP}/pause/preview-token` },
  { label: "mail.weekly.footer.settings", href: `${APP}/app/settings/pages#mail` },
] as const;

/** The seven the set draws, in its own order. */
export const PREVIEW_KINDS = [
  "magic-link",
  "report",
  "first-page",
  "draft-ready",
  "published",
  "weekly",
  "nurture",
] as const;

export type PreviewKind = (typeof PREVIEW_KINDS)[number];

/** Composes one kind. Async because every template module is imported
 *  through the env fixture, as the rest of `tests/mail` does. */
export async function composePreview(kind: PreviewKind): Promise<PreviewMail> {
  const composeMail = await composer();

  switch (kind) {
    case "magic-link": {
      const { buildMagicLink } = await import("../../../src/lib/mail/templates/magic-link");
      const mail = buildMagicLink({ href: `${APP}/signin?t=preview`, address: "you@example.com" });
      return composeMail({ kind, subject: mail.subject, preheader: mail.preheader, blocks: mail.blocks, reason: mail.reason });
    }
    case "report": {
      const { buildReport } = await import("../../../src/lib/mail/templates/report");
      const mail = buildReport({
        facts: {
          domain: "example.com",
          score: measured(62, AT),
          band: "band.score.hard-to-find",
          google: { n: 0, of: 12 },
          rival: { domain: "rival.example", links: 5, ownLinks: 0, siteUnseen: true },
          missing: NOTE_FACTS.missing,
          freeSearch: NOTE_FACTS.page.search,
        },
        href: `${APP}/scan/example.com`,
        removalAddress: "remove@reachkit.app",
      });
      return composeMail({
        kind,
        subject: mail.subject,
        subjectVars: mail.subjectVars,
        preheader: mail.preheader,
        preheaderVars: mail.preheaderVars,
        blocks: mail.blocks,
        reason: mail.reason,
        reasonVars: mail.reasonVars,
      });
    }
    case "first-page": {
      const { buildFirstPage } = await import("../../../src/lib/mail/templates/first-page");
      const mail = buildFirstPage({
        leadId: "00000000-0000-4000-8000-000000000000", email: "you@example.com", domain: "example.com",
        pageTitle: "How to choose onboarding software",
        markdown: "# How to choose onboarding software\n\nThe complete page, as written.\n\n## What to look for\n\nOne part.\n\n## Questions buyers ask\n\nAnother.",
        section: { opportunityId: "preview", title: { source: "model", text: "How to choose onboarding software" }, slug: { source: "model", text: "onboarding-software" }, target: { keyword: "best onboarding tools", volume: 2400 }, beats: "rival.example", format: "comparison_page", totalPages: 14, counts: { pagesRead: 23 } },
        pagesFound: 14,
      });
      return composeMail({
        kind,
        subject: mail.subject, subjectVars: mail.subjectVars,
        preheader: mail.preheader, preheaderVars: mail.preheaderVars,
        blocks: mail.blocks,
        reason: mail.reason,
        optOut: mail.optOut,
      });
    }
    case "draft-ready": {
      const { buildDraftReady } = await import("../../../src/lib/mail/templates/draft-ready");
      const mail = buildDraftReady({
        telling: PREVIEW_TELLING,
        publishesAt: "Tomorrow 07:00",
        stopHref: `${APP}/veto/preview`,
        readHref: `${APP}/app/draft/preview`,
        page: PREVIEW_PAGE,
        why: PREVIEW_WHY,
      });
      return composeMail({ kind, ...mail });
    }
    case "published": {
      const { buildPublished } = await import("../../../src/lib/mail/templates/published");
      const mail = buildPublished({ telling: PUBLISHED_TELLING, timeZone: PREVIEW_ZONE, page: PREVIEW_PAGE, counting: true });
      return composeMail({
        kind,
        subject: mail.subject,
        preheader: mail.preheader,
        blocks: mail.blocks,
        reason: mail.reason,
        optOut: UNSUBSCRIBE,
      });
    }
    case "weekly":
      return composeWeekly();
    case "nurture":
      return composeNurture(1);
  }
}

/** A lead whose report holds every reason: a written page, a competitor AI links more, and six missing searches. */
const NOTE_FACTS = {
  page: { leadId: "00000000-0000-4000-8000-000000000000", title: "How to Choose Onboarding Software", markdown: "# How to Choose Onboarding Software\n\nThe complete page, as written.\n\n## What to look for\n\nOne part.", search: "best onboarding tools", volume: 2400 },
  rival: { domain: "rival.example", links: 5, mentions: 1, of: 9 },
  missing: ["best onboarding tools", "employee onboarding checklist", "onboarding software pricing", "remote onboarding ideas", "hr onboarding app", "onboarding email template"].map((search, i) => ({ search, volume: i === 3 ? null : 2400 - i * 300, written: i === 0 })),
} as const;

/** A follow-up note on `at`, from `facts`. */
export async function composeNurture(touch: 1 | 2 | 3, facts: NoteFacts = NOTE_FACTS, at = SELLING_AT): Promise<PreviewMail> {
  const composeMail = await composer();
  const { buildNurture } = await import("../../../src/lib/mail/templates/nurture");
  return composeMail({ kind: "nurture", ...buildNurture({ email: "you@example.com", domain: "example.com", touch, at, facts })! });
}

/** The mail an unpaid checkout gets, for a lead whose free page was written. */
export async function composeCheckout(): Promise<PreviewMail> {
  const composeMail = await composer();
  const { buildCheckout } = await import("../../../src/lib/mail/templates/nurture/checkout");
  return composeMail({ kind: "nurture", ...buildCheckout({ email: "you@example.com", domain: "example.com", at: SELLING_AT, search: NOTE_FACTS.page.search }) });
}

/** A payment on an address that already had an account: what it brought back, a second one beside a cancelled plan, or one for a deleted account. */
export async function composePaidAgain(sample: "ended" | "paused" | "second" | "closed"): Promise<PreviewMail> {
  const composeMail = await composer();
  const { buildClosedPayment, buildSecondPurchase } = await import("../../../src/lib/mail/templates/account");
  if (sample === "second" || sample === "closed") return composeMail({ kind: "account", ...(sample === "second" ? buildSecondPurchase("Jan 14, 2027") : buildClosedPayment()) });
  const { buildCameBack } = await import("../../../src/lib/mail/templates/magic-link");
  return composeMail({ kind: "magic-link", ...buildCameBack({ href: `${APP}/signin?t=preview`, address: "you@example.com", hosting: true, paused: sample === "paused" }) });
}

/** The first day's mails, each state a send can take (SPEC §8, Onboarding mails). */
export async function composeDayOne(sample: "paid" | "paid-page" | "found" | "found-waiting" | "connected" | "first" | "first-read" | "first-connected" | "first-waiting" | "remind-page"): Promise<PreviewMail> {
  const composeMail = await composer();
  if (sample === "paid" || sample === "paid-page") {
    const { buildPaidMagicLink } = await import("../../../src/lib/mail/templates/magic-link");
    return composeMail({ kind: "magic-link", ...buildPaidMagicLink({ href: `${APP}/signin?t=preview`, address: "you@example.com", place: 7, plan: { cents: 4900, launch: true, startedAt: AT }, pageFirst: sample === "paid-page" }) });
  }
  if (sample === "remind-page") {
    const { buildSetupReminder } = await import("../../../src/lib/mail/templates/setup-reminder");
    return composeMail({ kind: "setup-reminder", ...buildSetupReminder({ signInHref: `${APP}/signin?t=preview`, at: AT, pageFirst: true }) });
  }
  if (sample === "found" || sample === "found-waiting" || sample === "connected") {
    const { buildConnected, buildSetupDone } = await import("../../../src/lib/mail/templates/account/onboarding");
    const week = [{ date: "2026-09-09", search: "water heater repair austin" }, { date: "2026-09-10", search: "drain cleaning cost austin" }];
    return composeMail({ kind: "account", ...(sample === "connected" ? buildConnected({ host: "blog.example.com", firstDay: "2026-09-09" }) : buildSetupDone({ domain: "example.com", market: "Plumbers in Austin", rivals: ["rival.example"], searches: 14, partial: false, connected: sample === "found", week, planHref: `${APP}/app/calendar`, at: AT })) });
  }
  const { buildDraftReady } = await import("../../../src/lib/mail/templates/draft-ready");
  const waiting = { ...PREVIEW_TELLING, destination: { site: "blog.example.com", copy: "mail.draftReady.dest.addressNotConnected" } } as TellableTelling;
  const mail = buildDraftReady({ telling: sample === "first-waiting" ? waiting : PREVIEW_TELLING, first: true, readBefore: sample === "first-read", connected: sample === "first-connected", found: { domain: "example.com", n: 14 }, publishesAt: "Sep 9, 2026, 10:00 AM EDT", stopHref: `${APP}/veto/preview`, readHref: `${APP}/app/draft/preview`, page: PREVIEW_PAGE, why: PREVIEW_WHY });
  return composeMail({ kind: "draft-ready", ...mail });
}

/** What last week did, by search, at its live address. */
const DID_PAGES = ["water heater repair austin", "drain cleaning cost austin", "toilet repair austin", "slab leak repair austin"].map((search, i) => ({
  search,
  liveUrl: `https://example.com/${search.replace(/ /g, "-")}`,
  update: i === 2,
}));
const DUE = "2026-10-26";
const CHECKED = { searches: 1240, questions: 36 };
type SampleWeek = { did: WeeklyDid; tiles: readonly Tile[]; days?: number; week?: number; needsYou?: WeeklyNeedsYou; connect?: { host: string; href: string; broken?: true } };
/** Visits over its 28-day window, as a hosted site's real send carries it beside the other three. */
const visits = (n: number | null, since: Date | null = null): Tile => (n === null ? { key: "visits", n, of: { kind: "unread" }, change: null, series: [] } : { key: "visits", n, of: { kind: "window", since }, fromGoogle: Math.round(n / 2), clicks: 3, change: null, series: [] });
const tile = (key: Tile["key"], n: number | null, m: number | null, more: Partial<Tile> = {}): Tile => ({ key, n, of: m === null ? { kind: "due" } : key === "pages" ? { kind: "all" } : { kind: "count", m }, change: null, series: [], ...more });
const shown = (n: number, change: Tile["change"]): Partial<Tile> => ({ shown: { kind: "shown", n }, change });

/** The weeks `mail:samples` renders (SPEC §8): every tile rose; only a page did, with one visit; a hard week with no page, a fall
 *  and a short plan; the first week; a page that needs the customer; not connected; and an address visitors cannot open. */
export const SAMPLE_WEEKS = {
  gains: {
    did: { at: AT, pages: DID_PAGES, setAside: { n: 2, arm: "replaced" }, checked: CHECKED },
    tiles: [tile("pages", 12, 12, { fresh: 4 }), tile("google", 8, 12, shown(1240, { kind: "up", n: 310 })), tile("ai", 6, 12, { mentioned: { k: 6, n: 40 } }), visits(48)],
  },
  page: {
    did: { at: AT, pages: DID_PAGES.slice(0, 1), checked: CHECKED },
    tiles: [tile("pages", 13, 13, { fresh: 1 }), tile("google", 8, 13, shown(1240, { kind: "same" })), tile("ai", 5, 13, { mentioned: { k: 1, n: 40 } }), visits(1)],
  },
  hard: {
    did: { at: AT, pages: [], setAside: { n: 1, arm: "unreplaced" }, checked: { searches: 12, questions: 12 } },
    tiles: [tile("pages", 5, 5), tile("google", 3, 5, shown(90, { kind: "down", n: 25 })), tile("ai", 0, 5, { mentioned: { k: 0, n: 36 } }), visits(12)],
    days: 4,
  },
  first: {
    did: { at: AT, pages: DID_PAGES.slice(0, 1), setAside: { n: 1, arm: "unreplaced" }, checked: CHECKED },
    tiles: [tile("pages", 1, 1, { fresh: 1 }), tile("google", null, null), tile("ai", 0, 1), visits(null)],
    week: 1,
  },
  waits: {
    did: { at: AT, pages: DID_PAGES.slice(0, 1), checked: CHECKED },
    tiles: [tile("pages", 6, 6, { fresh: 1 }), tile("google", 3, 6, shown(90, { kind: "same" })), tile("ai", 1, 6), visits(12, new Date("2026-10-06T12:00:00Z"))],
    needsYou: { line: "mail.weekly.needsYou", vars: { page: "emergency plumber austin" }, href: `${APP}/app/draft/preview` },
  },
  connect: {
    did: { at: AT, pages: [], checked: CHECKED },
    tiles: (["pages", "google", "ai", "visits"] as const).map((key) => ({ key, n: key === "pages" ? 0 : null, of: { kind: "none" }, change: null, series: [] })),
    week: 1,
    connect: { host: "blog.harborplumbing.example", href: `${APP}/setup/connect` },
  },
  broken: {
    did: { at: AT, pages: null, checked: CHECKED },
    tiles: [tile("pages", 5, 5), tile("google", 3, 5, shown(90, { kind: "same" })), tile("ai", 1, 5), visits(12)],
    connect: { host: "blog.harborplumbing.example", href: `${APP}/app/settings/pages`, broken: true },
  },
} as const satisfies Record<string, SampleWeek>;

/** Board MondayMail's sample week, or another of them. */
export async function composeWeekly(week: keyof typeof SAMPLE_WEEKS = "gains"): Promise<PreviewMail> {
  const composeMail = await composer();
  const { buildWeekly } = await import("../../../src/lib/mail/templates/weekly");
  const sample: SampleWeek = SAMPLE_WEEKS[week];
  const mail = buildWeekly({
    greeting: { name: "Dana", week: sample.week ?? 3, business: "harborplumbing.example" },
    calendar: WEEKLY_CALENDAR,
    ...(sample.connect === undefined ? {} : { connect: sample.connect }),
    ...(sample.needsYou === undefined ? {} : { needsYou: sample.needsYou }),
    ...(week === "page" ? { menuLink: "blog.harborplumbing.example" } : {}),
    did: sample.did,
    results: { tiles: sample.tiles, at: AT, due: DUE, goLive: null, firstPage: false },
    next: measured(WEEKLY_NEXT.slice(0, sample.days ?? WEEKLY_NEXT.length), AT),
  });
  return composeMail({
    kind: "weekly",
    subject: mail.subject,
    subjectVars: mail.subjectVars,
    preheader: mail.preheader,
    preheaderVars: mail.preheaderVars,
    blocks: mail.blocks,
    reason: mail.reason,
    measurement: { state: "complete" },
    optOut: UNSUBSCRIBE,
    footerLinks: WEEKLY_FOOTER,
  });
}

/** A launch deadline mail on its own day: a `nurture` note, so a state of that kind, filed in `variants/`. */
export async function composeDeadline(mail: "three" | "last"): Promise<PreviewMail> {
  const composeMail = await composer();
  const { buildDeadline } = await import("../../../src/lib/mail/templates/nurture/deadline");
  const { SALES } = await import("../../../src/lib/account/offer/launch");
  const { LAST_HOURS_MS } = await import("../../../src/lib/config/constants");
  const at = { three: new Date(SALES[0].ends - LAST_HOURS_MS), last: new Date(SALES[0].ends - 86_400_000) }[mail];
  const letter = buildDeadline({ email: "you@example.com", domain: "example.com", mail, at });
  return composeMail({ kind: "nurture", ...letter });
}

const LATER = { question: "Which cafe in Leeds takes dogs at breakfast?", words: "Dogs are welcome at every table outside, all day.", url: "https://harbourlanecafe.example/visit" };

/** The free first page's own mails (`src/lib/free-page`), as a visitor gets them, and the page a visitor's own words made. */
export type FlowSample = "page" | "again" | "words" | "ask" | "ask-more" | "failed" | "note-1" | "note-2" | "note-2-later" | "note-3" | "checkout" | "deadline" | "week-chatgpt" | "week-question" | "week-facts";
export async function composeFlow(sample: FlowSample): Promise<PreviewMail> {
  const composeMail = await composer();
  const flow = await import("../../../src/lib/mail/templates/first-page/flow");
  const state = (await import("../../../src/lib/free-page/example")).exampleState("example-flow-page");
  if (state?.kind !== "flow" || state.standing.kind !== "page") throw new Error("the example page is gone");
  const { page } = state.standing, lead = { id: "preview", email: state.email ?? "", domain: state.domain };
  const href = flow.ownHref(lead.id, "#offer"), week = (topic: string) => composeMail({ kind: "nurture", ...flow.buildFlowWeek(lead, flow.weekTopics({ ...page, laterQuestions: [LATER] }).find((each) => each.topic === topic)!, SELLING_AT) });
  const note = (touch: 1 | 2 | 3, laterQuestions = page.laterQuestions ?? []) => composeMail({ kind: "nurture", ...flow.buildFlowNote({ lead, touch, at: SELLING_AT, page: { ...page, laterQuestions } })! });
  switch (sample) {
    case "page":
      return composeMail({ kind: "first-page", ...flow.buildFlowPage(lead, page, SELLING_AT) });
    case "again":
      return composeMail({ kind: "first-page", ...flow.buildFlowLink(lead, page) });
    case "words":
      return composeMail({ kind: "first-page", ...flow.buildFlowPage(lead, { ...page, facts: page.facts.map((fact) => ({ ...fact, url: null })) }, SELLING_AT, true) });
    case "ask":
      return composeMail({ kind: "first-page-unavailable", ...flow.buildFlowAsk(lead, "site_unreadable") });
    case "ask-more":
      return composeMail({ kind: "first-page-unavailable", ...flow.buildFlowAsk(lead, "no_question") });
    case "failed":
      return composeMail({ kind: "first-page-unavailable", ...flow.buildFlowFailed(lead, "no_question") });
    case "note-1":
      return note(1);
    case "note-2":
      return note(2);
    case "note-2-later":
      return note(2, [LATER]);
    case "note-3":
      return note(3);
    case "week-chatgpt":
      return week("chatgpt");
    case "week-question":
      return week("question0");
    case "week-facts":
      return week("facts");
    case "checkout":
      return composeMail({ kind: "nurture", ...(await import("../../../src/lib/mail/templates/nurture/checkout")).buildCheckout({ email: lead.email, domain: lead.domain, at: SELLING_AT, search: page.question, href }) });
    case "deadline":
      return composeMail({ kind: "nurture", ...(await import("../../../src/lib/mail/templates/nurture/deadline")).buildDeadline({ email: lead.email, domain: lead.domain, mail: "last", at: new Date((await import("../../../src/lib/account/offer/launch")).SALES[0].ends - 86_400_000), href }) });
  }
}

/** SPEC §8's retention mails (issue 641). Their lines are owner-owed, so a
 *  preview shows each `TODO(copy)` marker where a sentence will go. */
export const RETENTION_PREVIEW_KINDS = [
  "cancellation",
  "win-back",
] as const;

/** Leaving, each state a send can take (SPEC §8, Retention). */
export async function composeLeaving(sample: "ended" | "ended-unpaid" | "ended-no-pages" | "offline-soon" | "saved" | "goodbye"): Promise<PreviewMail> {
  const composeMail = await composer();
  if (sample === "saved") return composeMail({ kind: "win-back", ...(await import("../../../src/lib/mail/templates/win-back")).buildWinback({ email: "you@example.com", at: new Date("2027-02-01T09:00:00Z") }) });
  const { buildGoodbye, buildHostingEnd } = await import("../../../src/lib/mail/templates/account");
  if (sample === "goodbye") return composeMail({ kind: "account", ...buildGoodbye({ host: "blog.example.com", freeReport: true, erasedBy: "Feb 7, 2027" }) });
  if (sample === "ended-no-pages") return composeMail({ kind: "cancellation", ...buildHostingEnd({ occasion: "access_ended", stopsOn: null }) });
  const stopsOn = "Feb 7, 2027";
  return composeMail({ kind: "account", ...(sample === "offline-soon" ? buildHostingEnd({ occasion: "seven_days", stopsOn, daysLeft: 7 }) : buildHostingEnd({ occasion: "access_ended", stopsOn, unpaid: sample === "ended-unpaid" })) });
}

export async function composeRetentionPreview(
  kind: (typeof RETENTION_PREVIEW_KINDS)[number]
): Promise<PreviewMail> {
  const composeMail = await composer();
  const email = "you@example.com";
  const mail = await (async () => {
    switch (kind) {
      case "cancellation":
        return (await import("../../../src/lib/mail/templates/cancellation")).buildCancellation({
          accessEndsOn: "Oct 8, 2026",
          launchPrice: "€49",
        });
      case "win-back":
        return (await import("../../../src/lib/mail/templates/win-back")).buildWinback({ email, at: new Date("2027-02-01T09:00:00Z"), page: { draftId: "preview", ...PREVIEW_PAGE, liveUrl: PUBLISHED_TELLING.liveUrl, offline: true } });
    }
  })();
  return composeMail({ kind, ...mail });
}

// ---------------------------------------------------------------------------
// Issue #339 — the four kinds outside the set's seven and the retention five.
//
// "Each kind seen in Gmail and Apple Mail" is a statement about the
// register, not about the approved set: a kind the set does not draw still
// leaves the product and still has to survive an inbox. These four are what
// is left once `PREVIEW_KINDS` and `RETENTION_PREVIEW_KINDS` are taken out
// of `MAIL_KINDS`, and `composeAnyKind` below is what holds the three lists
// to covering it.
// ---------------------------------------------------------------------------

/** The kinds the approved set does not draw. Two sequence mails, the
 *  account notice and the owner's own alert. */
export const REMAINING_PREVIEW_KINDS = [
  "first-page-unavailable",
  "setup-reminder",
  "account",
  "ops",
  "web-person",
] as const;

/** The cause the unavailable notice states, as the already-resolved key its
 *  template takes. Named here rather than read from
 *  `FIRST_PAGE_UNAVAILABLE_COPY`: that map lives in `leads/giveaway.ts`,
 *  which imports the lead store and the send seam, and a renderer that
 *  takes no database is the whole point of this module. */
const PREVIEW_CAUSE = "mail.firstPageUnavailable.writing-refused" satisfies CopyKey;

export async function composeRemainingPreview(
  kind: (typeof REMAINING_PREVIEW_KINDS)[number]
): Promise<PreviewMail> {
  const composeMail = await composer();

  switch (kind) {
    case "first-page-unavailable": {
      const { buildFirstPageUnavailable } = await import(
        "../../../src/lib/mail/templates/first-page-unavailable"
      );
      const mail = buildFirstPageUnavailable({ email: "you@example.com", domain: "example.com", causeLine: PREVIEW_CAUSE, missing: NOTE_FACTS.missing });
      return composeMail({
        kind,
        subject: mail.subject, subjectVars: mail.subjectVars,
        preheader: mail.preheader,
        blocks: mail.blocks,
        reason: mail.reason,
        optOut: mail.optOut,
      });
    }
    case "setup-reminder": {
      const { buildSetupReminder } = await import("../../../src/lib/mail/templates/setup-reminder");
      const mail = buildSetupReminder({ signInHref: `${APP}/signin?t=preview&next=/app/setup`, at: new Date() });
      return composeMail({ kind, subject: mail.subject, preheader: mail.preheader, blocks: mail.blocks, reason: mail.reason });
    }
    case "account": {
      // The 15-minute chase with a link — SPEC §8's Onboarding row is where
      // this kind is sent on the paying path, and the arm that carries a
      // link is the one a founder who has just paid receives. The kind's
      // other arms (second purchase, address moved, hosting end, deleted
      // account, a broken destination) wear this same shell.
      const { buildChaseWithLink } = await import("../../../src/lib/mail/templates/account");
      const mail = buildChaseWithLink({ href: `${APP}/signin?t=preview`, place: 7 });
      return composeMail({ kind, subject: mail.subject, preheader: mail.preheader, blocks: mail.blocks, reason: mail.reason });
    }
    case "ops": {
      // §6.5's spend ceiling, which is the occasion the register row cites.
      // The incident alert beside it (issue #330) draws the same three
      // blocks, so one render answers for both.
      const { buildSpendCeilingAlert } = await import("../../../src/lib/mail/templates/ops");
      const mail = buildSpendCeilingAlert({ occasion: "reached", spentCents: 1240, ceilingCents: 1200 });
      if (mail === null) throw new Error("a reached ceiling is told at once");
      return composeMail({ kind, subject: mail.subject, blocks: mail.blocks });
    }
    case "web-person": {
      const { buildWebPersonMail } = await import("../../../src/lib/mail/templates/web-person");
      const { guideView } = await import("../../../src/lib/publish/destinations/hosted/dns-guide");
      const record = { type: "CNAME", name: "help.example.com", value: "hosted.example.net" };
      const view = guideView({ record, where: { kind: "provider", provider: "Cloudflare", guide: "cloudflare" }, zone: "example.com" });
      return composeMail({ kind, ...buildWebPersonMail({ domain: "example.com", host: record.name, email: "dana@example.com", view }) });
    }
  }
}

function isPreviewKind(kind: MailKind): kind is PreviewKind {
  return (PREVIEW_KINDS as readonly string[]).includes(kind);
}

function isRetentionKind(kind: MailKind): kind is (typeof RETENTION_PREVIEW_KINDS)[number] {
  return (RETENTION_PREVIEW_KINDS as readonly string[]).includes(kind);
}

/** One kind of the register, composed. The two guards narrow what is left
 *  to `REMAINING_PREVIEW_KINDS`, so a row added to `MAIL_KINDS` with no
 *  fixture is a type error on the last line rather than a missing file at
 *  render time. */
export async function composeAnyKind(kind: MailKind): Promise<PreviewMail> {
  if (isPreviewKind(kind)) return composePreview(kind);
  if (isRetentionKind(kind)) return composeRetentionPreview(kind);
  return composeRemainingPreview(kind);
}
