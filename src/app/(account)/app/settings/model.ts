// BUILD §4.7 — the whole of what Settings states, in one shape.
//
// "Assemble `SettingsModel` from one read of `sites`, `destinations` and `users`, with notification
// toggles projected from the stoppable subset of `MAIL_KINDS` rather than hand-written."
//
// `assembleSettings` is pure: facts in, model out. The reading of those facts
// is `provider.ts`'s. Keeping the assembly pure is what lets every criterion be
// decided by a test with no database at all.
//
// The model carries a value for each of the fourteen settings a customer may change and nothing a
// control could bind to besides. It carries no measurement, no derived number and no billing figure
// at all: the next invoice, the card and the invoice history stay off every ReachKit surface
// (`billing.ts`).
//
// **`vetoHours` is read, never corrected.** The rule — a whole multiple of 24 in [0, 168] — belongs
// to the publishing settings writer and to nothing else. "A read that 'corrects' a stored value
// would hide the very state [the] validator exists to prevent from ever being stored", so this
// module validates nothing and the screen renders what is there.
import type { WritingVoice } from "@/lib/generate/voice/register";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, localeKey, localeOf, type Locale, type Place } from "@/lib/locale/locales";
import type { DestinationView } from "@/lib/publish/types";
import { recordForHost, type DnsRecord } from "@/lib/publish/setup/cards";
import type { ACCOUNT_NOTE_KEYS } from "@/lib/account/identity/notes";
import { formatDateTime, formatDayDate } from "../_shell/format";
import type { BillingSummary, PlanState } from "./billing";
import { OFFER_CHECKIN_DAYS, SITE_PRICE_EUR_CENTS } from "@/lib/config/constants";
import type { PlanPrice } from "@/lib/account/billing";
import { euros, priceCentsAt } from "@/lib/account/offer/launch";
import type { NotifyKind } from "@/lib/mail/kinds";
import { notificationRows, type NotificationRow } from "./notifications";

/** The destination read model, entire — **the registry's own `DestinationView`, not a narrower copy
 * of it**.
 *
 * This screen carried three fields of its own until the registry landed
 * (an id, a kind and a health), and with them it could not render the
 * one written line a broken destination owes the customer. A screen-shaped copy of an engine's
 * read model is how a surface ends up unable to say what the engine
 * knows, so there is one shape and the screen reads it.
 *
 * `health` is a **state** and never an error: under `expired` the queue holds — it is not a
 * failure the screen apologises for. */
export type { DestinationHealth, DestinationView } from "@/lib/publish/types";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** A destination as this screen renders it: the registry's view, plus the record a hosted
 * destination still waiting for DNS asks the customer to create. `null` on a row with no host of
 * its own. */
export type SettingsDestination = DestinationView & { dns: DnsRecord | null };

export interface PublishingSettings {
  /** A whole multiple of 24 in [0, 168] — the screen's whole days 0 to 7
   *  (`VETO.minDays` / `VETO.maxDays`). The value the validator produced,
   *  not a value this module checked. */
  vetoHours: number;
  /** Time of day, as stored: 24-hour `HH:MM`. */
  publishTime: string;
  /** The one stored zone preference — the zone every time this screen and the shell state is
   * expressed in. */
  timeZone: string;
  /** Whether pages publish at all. */
  enabled: boolean;
}

/** What `src/lib/account/billing`'s `billingSummary` answers, as this screen needs it. Deliberately
 * three members and no billing value: the next invoice, the card and the invoice history stay off
 * every ReachKit surface (`billing.ts`). */
/**
 * The billing facts, or the arm that says they could not be read.
 *
 * **A union, not a nullable field.** An unreadable read never falls back to a stand-in plan state
 * or date. There is no honest value for either, so the shape has no place to put one: the
 * `readable: false` arm carries the control and nothing else, and the three sentences are what the
 * card states in their place.
 */
export type BillingFacts =
  | {
      readable: true;
      state: PlanState;
      /** `users.paid_through` — the access gate, the exact date their access ends. It is also the
       * day the next invoice falls, which is why S18's "next invoice" row needs no second date and
       * no second read. */
      paidThrough: Date;
      /** The day hosted pages go offline once cancelled or ended, else `null`. */
      pagesOfflineOn: Date | null;
      /** `users.plan_status` read as a failed payment, or `null` where it says nothing we know. */
      paymentFailed: boolean | null;
      /** The one destination. */
      surfaceHref: string;
      /** The customer's own price from Stripe; `null` where it could not be read. */
      plan: PlanPrice | null;
      /** The founder place this account holds, and whether it started just after the last went; `null` where it could not be read. */
      founder: { place: { place: number; takenAt: Date } | null; late: boolean } | null;
    }
  | { readable: false; surfaceHref: string };

/** ReachKit's conclusion, as Settings' *Market and rivals* states it — one line of reason for the
 * category and for each rival. */
export interface MarketConcluded {
  category: string;
  categoryReason: string;
  reasons: Readonly<Record<string, string>>;
  categoryOverridden: boolean;
  rivalsOverridden: boolean;
}

export interface SettingsModel {
  market: {
    category: string;
    /** The city or area served; `null` for nationwide or online, absent where nothing has said. */
    place?: Place | null;
    /** The place was looked up and not found, so results are for the whole country. */
    unplaced: boolean;
    /** A changed website, market, country or city the current scan has not measured. */
    unmeasured: boolean;
  };
  competitors: readonly string[];
  /** The rivals the current scan measured against; `null` before any scan. */
  measuredRivals: readonly string[] | null;
  /** What ReachKit concluded — the category's reason and each rival's — and whether the founder
   * overrode either. `null` where ReachKit has concluded nothing for this site yet. */
  concluded: MarketConcluded | null;
  /** The pair measured, as `localeKey` spells it, and every pair on the list, the ones the site
   * declares first. */
  locale: { current: string; options: readonly string[] };
  domain: string;
  publishing: PublishingSettings;
  destinations: readonly SettingsDestination[];
  /** `writing` is the voice the customer fixed for their pages; `null` leaves it to ReachKit. */
  voice: { text: string; writing: WritingVoice | null };
  doNotClaim: readonly string[];
  notifications: readonly NotificationRow[];
  account: AccountCardView;
  unread: readonly SettingsRead[];
}

/**
 * The account card, as the screen states it.
 *
 * `noteKeys` is `accountCard()`'s own list, in its order, and not a copy of it, which would go
 * stale the day a third is added. The card speaks no sentence of its own — it renders the keys it
 * is handed.
 */
/** The account half of `SettingsFacts`, named so the provider's read and
 *  its fallback are one shape and a field cannot be forgotten in either. */
export interface AccountFacts {
  name: string | null;
  email: string;
  pendingEmail: { email: string; expiresAt: Date } | null;
  noteKeys: typeof ACCOUNT_NOTE_KEYS;
}

export interface AccountCardView {
  /** `null` where the account has stated no name. */
  name: string | null;
  email: string;
  /** The address awaiting confirmation and the moment its link lapses, as
   *  a written moment in the customer's own zone — or `null`. */
  pending: { email: string; expiresAt: string } | null;
  noteKeys: typeof ACCOUNT_NOTE_KEYS;
}

/** Everything Settings reads, before it is a model. */
export interface SettingsFacts {
  /**
   * The instant this screen is being read at.
   *
   * A fact like every other, and a parameter rather than a clock read inside `assembleSettings`.
   * Two things follow from it. The function's own header says it is pure — facts in, model out —
   * and a `new Date()` in the middle of it made that untrue: the same facts gave two different
   * models on two different weeks. And the market card carries two dates that must mean the same
   * moment, `pendingChange`'s and `wouldTakeEffectOn`'s; the store read the clock once for the
   * first and the model read it again for the second, so a render that straddled the boundary
   * between them would have stated two different weeks on one card.
   */
  now: Date;
  /** `sites` (§10). */
  domain: string;
  /** `pendingChanges()` names the website, the market, the country or the city. */
  pendingChange: boolean;
  category: string;
  place?: Place | null;
  unplaced?: boolean;
  competitors: readonly string[];
  /** `pendingChanges()`'s measured side: who the current scan compared. */
  measuredRivals: readonly string[] | null;
  /** From `sites.market`. */
  concluded: MarketConcluded | null;
  /** `sites.country` and `sites.language`, and the other markets the newest pass read the site
   * declaring (`alsoServes`). Absent only where unread. */
  locale?: { current: Locale; alsoServes: readonly string[] };
  vetoHours: number;
  publishTime: string;
  timeZone: string;
  publishingEnabled: boolean;
  voiceText: string;
  /** `sites.writing_voice`; `null` is not chosen. Absent only where unread. */
  writingVoice?: WritingVoice | null;
  doNotClaim: readonly string[];
  /** `destinations` (§10), health included — read as a state. */
  destinations: readonly DestinationView[];
  /** The value of the record a hosted destination is waiting on: this site's own (`siteEdgeOf`), the one setup showed. */
  cnameTarget: string;
  /** `users` (§10), plus the notify preferences the toggles read. A kind
   *  absent from the record reads as on. `name` is `null` where the account
   *  has not stated one — `accountCard()` returns the column as it is, and
   *  a blank is a fact rather than a missing string to be filled in. */
  name: string | null;
  email: string;
  /** The address change awaiting confirmation, or `null`. An **instant** here and a written moment
   * on the model, the same one-place-only rule `BillingFacts.paidThrough` follows. A change past
   * its window arrives here as `null`: the window is computed by `accountCard()` and never stored,
   * so its lapse needs no sweeper and this screen holds no clock of its own. */
  pendingEmail: { email: string; expiresAt: Date } | null;
  /** The two note lines, in order — `accountCard()`'s `noteKeys`, carried through untouched. */
  noteKeys: typeof ACCOUNT_NOTE_KEYS;
  notifyPrefs: Partial<Record<NotifyKind, boolean>>;
  /** The strict reads that failed; their fields hold no value, so a panel that states one draws its error line instead. */
  unread?: readonly SettingsRead[];
}

/** The reads with no honest degraded arm, named so a panel can say which ones it states. */
export type SettingsRead = "answers" | "measured" | "publishing" | "publishingOn" | "site" | "notify" | "card" | "destinations" | "locale" | "writingVoice";

/** The model when every read a panel states landed; else it throws, and the panel's boundary draws its error. */
export function readsLanded(settings: SettingsModel, ...reads: readonly SettingsRead[]): SettingsModel {
  const failed = reads.filter((read) => settings.unread.includes(read));
  if (failed.length > 0) throw new Error(`settings reads failed: ${failed.join(",")}`);
  return settings;
}

/** The one CNAME a hosted address is reached by, live or still waiting: `recordForHost`'s, never composed twice. */
function dnsFor(view: DestinationView, cnameTarget: string): DnsRecord | null {
  if (view.hostname === null) return null;
  return recordForHost({ hostname: view.hostname, siteEdge: cnameTarget });
}

/** The pair a declared BCP-47 tag names on the list: `de-at`, or a country
 *  ending's `und-ch`. A language alone names no country, so no pair. */
function pairOfTag(tag: string): Locale | null {
  const [language, region] = tag.toLowerCase().split("-");
  if (region === undefined || language === undefined) return null;
  const country = region.toUpperCase();
  return language === "und" ? (SUPPORTED_LOCALES.find((each) => each.country === country) ?? null) : localeOf(country, language);
}

/** Every pair on the list, the measured one and the ones the site declares
 *  first, each group in list order. */
export function localeChoices(current: Locale, alsoServes: readonly string[]): string[] {
  const declared = new Set([localeKey(current), ...alsoServes.flatMap((tag) => { const pair = pairOfTag(tag); return pair === null ? [] : [localeKey(pair)]; })]);
  return SUPPORTED_LOCALES.map(localeKey).sort((a, b) => Number(declared.has(b)) - Number(declared.has(a)));
}

/** The billing card from its facts alone, so the billing tab needs no other read. */
export function billingSummaryOf(billing: BillingFacts, timeZone: string, now: Date): BillingSummary {
  const plan = billing.readable ? billing.plan : null;
  const live = billing.readable && billing.state !== "ended";
  const taken = plan?.launch === true && live ? plan.startedAt : null;
  // A founder place is kept whatever the clock says; only its holder has check-ins.
  const place = live ? (billing.founder?.place ?? null) : null;
  // Only the next check-in is drawn, and it stays until its own day has ended in the account's zone.
  const day = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const checkIn = place === null ? undefined : OFFER_CHECKIN_DAYS.map((days) => new Date(place.takenAt.getTime() + days * DAY_MS)).find((at) => day(at) >= day(now));
  return billing.readable
    ? {
        readable: true,
        state: billing.state,
        // The one place the paid-through instant becomes a day a customer
        // reads, in the zone they stated. A card that formatted it would
        // be a second formatter, and the two would disagree the day one
        // of them was corrected.
        accessUntil: formatDayDate(billing.paidThrough, timeZone),
        pagesOffline: billing.pagesOfflineOn === null ? null : { on: formatDayDate(billing.pagesOfflineOn, timeZone), past: billing.pagesOfflineOn.getTime() <= now.getTime() },
        paymentFailed: billing.paymentFailed,
        surfaceHref: billing.surfaceHref,
        // Ended draws no amount: Start Again states the day's price.
        price: plan === null || !live ? null : euros(plan.cents),
        site: plan?.siteCents === undefined || !live ? null : euros(plan.siteCents),
        startPrice: plan === null || live ? null : euros(priceCentsAt(now) + (plan.siteCents === undefined ? 0 : SITE_PRICE_EUR_CENTS)),
        customerSince: taken === null ? null : formatDayDate(taken, timeZone),
        place: place?.place ?? null,
        late: taken !== null && billing.founder?.late === true,
        nextCheckIn: checkIn === undefined || billing.state !== "active" ? null : formatDayDate(checkIn, timeZone),
      }
    : { readable: false, surfaceHref: billing.surfaceHref };
}

/** The account card from its facts alone, so the account tab needs no other settings read. */
export function accountCardOf(facts: AccountFacts, timeZone: string): AccountCardView {
  const pending = facts.pendingEmail;
  return { name: facts.name, email: facts.email, pending: pending === null ? null : { email: pending.email, expiresAt: formatDateTime(pending.expiresAt, timeZone) }, noteKeys: facts.noteKeys };
}

export function assembleSettings(facts: SettingsFacts): SettingsModel {
  return {
    market: { category: facts.category, place: facts.place, unplaced: facts.unplaced === true, unmeasured: facts.pendingChange },
    competitors: facts.competitors,
    measuredRivals: facts.measuredRivals,
    concluded: facts.concluded,
    locale: {
      current: localeKey(facts.locale?.current ?? DEFAULT_LOCALE),
      options: localeChoices(facts.locale?.current ?? DEFAULT_LOCALE, facts.locale?.alsoServes ?? []),
    },
    domain: facts.domain,
    publishing: {
      vetoHours: facts.vetoHours,
      publishTime: facts.publishTime,
      timeZone: facts.timeZone,
      enabled: facts.publishingEnabled,
    },
    destinations: facts.destinations.map((view) => ({ ...view, dns: dnsFor(view, facts.cnameTarget) })),
    voice: { text: facts.voiceText, writing: facts.writingVoice ?? null },
    doNotClaim: facts.doNotClaim,
    notifications: notificationRows(facts.notifyPrefs),
    account: accountCardOf(facts, facts.timeZone),
    unread: facts.unread ?? [],
  };
}
