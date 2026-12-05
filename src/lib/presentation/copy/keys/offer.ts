// BUILD §2.5 — the offer's sentences.
// src/lib/presentation/copy/keys/offer.ts — BP-020 decision 5, WO-041
//
// The price and offer surfaces' sentences, BP-030 and BP-031 — the
// twelfth partition, added by the planner under constitution rule 1.1 (see
// WO-041 "## Decision taken under rule 1.1", second entry): BP-020
// decision 5 named eleven partitions before the seven BP-001-owned
// surfaces existed, and /pricing's sentences have no module in that list.
// Declared here, where the partition list is written once anyway, so
// registry.ts keeps exactly one author.
//
// Nine keys seeded (WO-041 step 4): BP-030's PRICE_COPY_KEYS (price.*) and
// BP-031's offer.* keys. Seeded as empty values, owner-owed — no string
// was written here (constitution §1). The four offer.cadence.*/offer.veto.*
// keys carry a `value` slot: the values are BP-005 pins supplied by BP-031's
// offerTerms(), never written into the sentence here.
//
// 2026-09-04: the owner ruled on seven of the nine (WO-041 `## Log`, this
// date's ruling) — `price.interval`, `offer.start` and the
// four `offer.cadence.*`/`offer.veto.*` slotted lines — filled verbatim,
// byte for byte, and no longer owner-owed. `offer.cancel_self_service` was
// not part of this ruling.
//
// 2026-09-10, issue #459: the owner approved the drafted copy for
// every key this partition still owed ("copy proposal approved"; proposal
// sheet artifact 546f45a0-a996-4d25-b85e-fb03fda7b102), and the 6 approved
// strings — `plan.single` and the four `*.value`
// lines — are applied here byte for byte.
import type { CopyPartition } from "../registry.ts";

export const OFFER_COPY = Object.freeze({
  "price.interval": "a month",
  // Issue 1068, board R12-2: the price close's heading on the report.
  // Drafted; the owner corrects the wording.
  "offer.close.heading": "Get Found on Google and AI",
  // Board PubReport (issue 1724, drafted): the offer where the report found pages to write.
  "offer.found.heading": "We Write These Pages for You",
  "offer.found.line": "Written from facts on your own site. All on autopilot.",
  // The control carries the price a checkout started now is sold, through its slot.
  "offer.start.priced": "Start Now for {price} a Month",

  // The pricing page's veto line: the window is the pin's, through its slot.
  "offer.pricing.veto": "{hours} hours to stop any page before it goes live",

  // 2026-09-06, issue #34: the plan's own name, which §4.7's Billing card
  // states beside the price. One key, because there is one plan and no
  // upgrade, downgrade, annual billing, seat or add-on to name a second
  // (REQ-022 c3, REQ-076's non-goal). It sits in this partition rather than
  // in `settings.*` because it is the same public product fact the price
  // surfaces state, not a sentence about one customer's account —
  // REQ-097's own non-goal draws that line.
  "plan.single": "Up to {weekPages} pages a week",

  // 2026-09-13, issue #624: what the offer says when the vendor refuses to
  // open checkout. The approved set draws no refused state on S4.
  "offer.checkout.refused": "We couldn’t start checkout. Try again in a moment.",
  // The visitor's network is past the checkout limit, which is counted per clock hour.
  "offer.checkout.refused.limit": "Your network has started too many checkouts this hour. Checkout works again within the hour, or now on another connection, like mobile data.",

  // The launch offer: every figure and date is a slot from `constants/offer.ts` and `account/offer/launch.ts`.
  "offer.name": "Get Found Launch",
  "offer.banner.promise": "Set up in about {minutes} minutes, and we do the rest",
  "offer.launch.line": "Lock in {price} a month, {saving} below the {listPrice} new customers pay from {listFrom}. Start by {endsOn} to save {yearSaving} every year you stay.",
  "offer.launch.days": "{days} days left to lock in {price} a month, not {listPrice}. Start by {endsOn} to save {yearSaving} every year you stay.",
  "offer.launch.last": "Under 24 hours left to lock in {price} a month, not {listPrice}. Start before 23:59 UTC to save {yearSaving} every year you stay.",
  "offer.launch.places": "Founder’s extras: {left} of {places} left.",
  "offer.bar.before": "Lock in {price}, not {listPrice}, by {endsOn}",
  "offer.bar.days": "{days} days left to lock in {price}",
  "offer.bar.last": "Under 24 hours left to lock in {price}",
  "offer.banner.see": "See the Offer",
  "offer.banner.label": "Offer",
  "offer.card.badge": "{name}",
  "offer.card.now.title": "Start by {endsOn}",
  "offer.card.now.desc": "a month: {saving} less, and it never goes up",
  "offer.card.later.title": "New Customers",
  "offer.card.later.desc": "a month from {listFrom}",
  "offer.card.later.line": "Save {yearSaving} a year: new customers pay {listPrice} a month from {listFrom}.",
  "offer.card.why": "We’re launching, and our first customers help shape ReachKit. That’s why they keep this price.",
  "offer.card.until": "Offer ends 23:59 UTC on {endsOnFull}, and that date won’t move.",
  "offer.guarantee.title": "{guaranteeDays}-Day Worth-It Guarantee",
  "offer.guarantee.line": "Not worth it to you in your first {guaranteeDays} days? Reply to any of our emails and we refund your first payment in full.",
  "offer.guarantee.keep": "You keep a download of every page we wrote.",
  "pricing.faq.refund.q": "Can I get my money back?",
  "pricing.faq.refund.a": "Yes, within {guaranteeDays} days: reply to any email for your first payment back. You keep a download of every page we wrote.",
  "offer.before.title": "Before You Pay",
  "offer.before.read": "Read your report and first page before you pay",
  "offer.before.export": "Download all your pages any time",
  "offer.before.own": "See pages ReachKit wrote for its own site",
  "offer.before.scans": "See reports on real businesses in the Scan Library",
  // A launch customer's Settings › Billing rows and setup's help line; the line's help half is for every buyer.
  "offer.billing.spot": "Launch customer",
  "offer.billing.lock": "Your price stays {price} a month while this subscription runs.",
  "offer.billing.ends": "Your {price} launch price ends with this subscription on {date}. Resume before then to keep it.",
  "offer.billing.since": "Customer since",
  "offer.billing.checkin": "Next check-in",
  "offer.founder": "Email the Founder",
  "offer.setup.lock": "You’re a launch customer: your price stays {price} a month as long as you stay.",
  "offer.setup.place": "You have founder place {place} of {places}. Your price stays {price} a month.",
  "offer.setup.help.all": "Stuck? Email us at {address} and we’ll help you finish.",
  "offer.setup.late": "You keep the full plan and the {guaranteeDays}-Day Worth-It Guarantee. The founder places filled up just before you started.",
  "offer.billing.place": "Founder place {place} of {places}",
  "offer.setup.help": "Stuck? We’ll set it up with you on a call.",
  "offer.setup.book": "Book {callMinutes} Minutes",
  // The price a lead or former customer is offered at send time: the launch price before the end, the plain one after.
  // The pricing card, top to bottom: what you get, its cost elsewhere, the price, the founder's extras, and the sources.
  "offer.card.found.title": "Get Found on Google and AI",
  "offer.card.lead": "Every week we write and publish pages that help buyers find you. Setup takes about {minutes} minutes, then it runs on its own.",
  "offer.stack.title": "What You Get Every Month",
  "offer.stack.costs": "Cost elsewhere",
  "offer.stack.pages.title": "Pages Written and Published for You",
  "offer.stack.pages.problem": "No time to write?",
  "offer.stack.pages.line": "Up to {weekPages} pages a week, new or updated, live on your site.",
  "offer.stack.pages.value": "{pagesValue} a month¹",
  "offer.stack.watch.title": "Google and AI Answers, Watched Weekly",
  "offer.stack.watch.problem": "Don’t know which competitors AI answers mention?",
  "offer.stack.watch.line": "Every Monday we watch Google, AI answers and up to {rivals} competitors.",
  "offer.stack.watch.value": "{watchValue} a month²",
  "offer.stack.check.title": "Your Whole Site Checked",
  "offer.stack.check.problem": "Something broken that you can’t see?",
  "offer.stack.check.line": "We list each problem with its fix, and check again every Monday.",
  "offer.stack.check.value": "{checkValue}, once³",
  "offer.stack.more.title": "Also Included",
  "offer.stack.total": "{workTotal} of work every month, for {price}.",
  "offer.card.save.title": "Save {yearSaving} Every Year You Stay",
  "offer.card.save.days.title": "{days} Days Left to Save {yearSaving}",
  "offer.card.save.last.title": "Final Hours to Save {yearSaving}",
  "offer.card.start.now": "Start now and your first pages go live in week 1.",
  "offer.start.left": "{left} of {places} founder places left",
  "offer.extras.title": "The Founder’s Extras",
  "offer.extras.value": "{extrasValue}, once⁴",
  "offer.extras.first": "For the first {places} customers",
  "offer.extras.left": "{left} of {places} left",
  "offer.extras.why": "The founder does each one himself, so places stop at {places}.",
  "offer.extras.call.title": "Founder Setup Call",
  "offer.extras.call.problem": "Not technical?",
  "offer.extras.call.line": "We connect your site with you on a {callMinutes}-minute call.",
  "offer.extras.video.title": "Your Report, Explained",
  "offer.extras.video.problem": "Not sure what your report means?",
  "offer.extras.video.line": "The founder explains your report on video, within a day of starting.",
  "offer.extras.checkins.title": "Founder Check-ins",
  "offer.extras.checkins.problem": "Worried you’ll lose track?",
  "offer.extras.checkins.line": "The founder checks in with you after two weeks and after a month.",
  "offer.extras.email.title": "Founder Direct Line",
  "offer.extras.email.problem": "Nobody to ask?",
  "offer.extras.email.line": "Email the founder directly, any time.",
  "offer.extras.gone": "All {places} founder places are taken. Everything else here is still included.",
  "offer.stack.source.pages": "¹ Ahrefs survey of {marketers} marketers, {pageYear}: an AI-written post costs {pageUsd} on average. That’s {pageValue} a page, counted at one page a week.",
  "offer.stack.source.watch": "² Otterly.AI’s Lite plan for AI answer tracking, before tax, read {watchReadOn}.",
  "offer.stack.source.check": "³ A site audit commonly costs {checkLow} to {checkHigh}; we use the low end. WebFX survey of {businesses} US businesses.",
  "offer.stack.source.extras": "⁴ One founder hour at {hourUsd}, the low end of the most common fee. Ahrefs survey of {providers} providers, {agencyYear}.",
  "offer.stack.source.rate": "Dollar prices are shown in euros at {usdPerEur} dollars to the euro.",
  // FAQ entries on Pricing: one website, the founder places (launch only).
  "pricing.faq.sites.q": "Does one plan cover more than one website?",
  "pricing.faq.sites.a": "Each plan covers one website and up to {weekPages} pages a week.",
  "pricing.faq.places.q": "Who gets the founder’s extras?",
  "pricing.faq.places.a": "The first {places} customers to start by {endsOn}, and a place is never reopened. Everyone who starts by then keeps {price} a month and the full plan.",
  "mail.offer.price": "{price} a month, not {listPrice}, if you start by {endsOn}, saving {yearSaving} a year",
  "mail.offer.plain": "{price} a month, everything included",
}) satisfies CopyPartition;
