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
  "offer.found.line": "Written from your own site and put live for you.",
  // The control carries the price a checkout started now is sold, through its slot.
  "offer.start.priced": "Start Now for {price} a Month",

  // The pricing card's veto row: the window itself is said in the FAQ.
  "offer.pricing.veto": "Edit or stop any page before it goes live",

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
  "offer.name.launch": "Founding 20 Launch",
  "offer.name.kickstart": "New Year Kickstart",
  "offer.bar.before": "Lock in {price}, not {listPrice}, by {endsOn}",
  // The offer banner (board OfferBanner): a sale's name or its last hours, the struck standard price, its price, the clock.
  "offer.banner.name": "{name}.",
  "offer.banner.standard": "Standard price {standardPrice}, now",
  "offer.banner.price": "{price} a month.",
  "offer.banner.last": "Last hours.",
  "offer.banner.last.price": "{price}.",
  "offer.banner.never": "Never again.",
  "offer.banner.ends": "Ends in",
  "offer.banner.timer": "Ends {endsOn}, 23:59 UTC",
  "offer.banner.standing": "Scan Free. See What Buyers See.",
  "offer.banner.see": "See the Offer",
  "offer.banner.see.short": "Offer",
  "offer.banner.label": "Offer",
  "offer.clock.days": "d",
  "offer.clock.hours": "h",
  "offer.clock.minutes": "m",
  "offer.clock.seconds": "s",
  "offer.card.badge": "{name}",
  "offer.card.now.desc": "Yours for as long as you stay. New customers pay {listPrice} from {listFrom}, then {standingPrice} from {standingFrom}.",
  "offer.card.now.next": "Yours for as long as you stay. New customers pay {listPrice} from {listFrom}.",
  "offer.card.later.line": "New customers pay {listPrice} a month from {listFrom}.",
  "offer.card.until": "Start by 23:59 UTC on {endsOnFull}.",
  "offer.guarantee.title": "{guaranteeDays}-Day Worth-It Guarantee",
  "offer.guarantee.line": "Not worth it in {guaranteeDays} days? Reply to any email for your money back.",
  "pricing.faq.refund.q": "Can I get my money back?",
  "pricing.faq.refund.a": "Yes, within {guaranteeDays} days: reply to any email for your first payment back. You keep a download of every page we wrote.",
  "offer.before.own": "See pages ReachKit wrote for its own site",
  // A launch customer's Settings › Billing rows and setup's help line; the line's help half is for every buyer.
  "offer.billing.spot": "Launch customer",
  "offer.billing.lock": "Your price stays {price} a month while this subscription runs.",
  "offer.billing.ends": "Your {price} launch price ends with this subscription on {date}. Resume before then to keep it.",
  "offer.billing.since": "Customer since",
  "offer.billing.checkin": "Next check-in",
  "offer.founder": "Email the Founder",
  "offer.setup.lock": "{price} a Month. Locked.",
  "offer.setup.lock.line": "Yours while you stay. Guarantee included.",
  "offer.setup.place": "Founding Place {place} Is Yours.",
  "offer.setup.place.line": "{price} a month, locked while you stay.",
  "offer.setup.place.call": "Next: your setup call.",
  "offer.setup.help.all": "Stuck? Email us at {address} and we’ll help you finish.",
  "offer.setup.late": "You keep the full plan and the {guaranteeDays}-Day Worth-It Guarantee. The founding places filled up just before you started.",
  "offer.billing.place": "Founding place {place} of {places}",
  "offer.setup.book": "Book My Setup Call",
  // The price a lead or former customer is offered at send time: the launch price before the end, the plain one after.
  // The pricing card, top to bottom: what you get, its cost elsewhere, how that is valued, the founder's extras, and the price.
  "offer.card.found.title": "Get Found on Google and AI",
  "offer.stack.title": "What You Get Every Month",
  "offer.stack.costs": "Cost elsewhere",
  "offer.stack.pages.line": "Up to {weekPages} pages a week, written and put live on your site",
  "offer.stack.pages.value": "{pagesValue} a month",
  "offer.stack.watch.line": "ChatGPT and Google checked every Monday, for you and up to {rivals} competitors",
  "offer.stack.watch.value": "{watchValue} a month",
  "offer.stack.check.line": "Your whole site checked, with a fix for each problem",
  "offer.stack.check.value": "{checkValue}, once",
  "offer.stack.total": "{workTotal} of work every month, for {price}.",
  "offer.stack.how": "How we value the work",
  "offer.stack.how.basis": "From what each part costs elsewhere, at the low end.",
  "offer.stack.how.pages": "An AI-written page averages {pageUsd}, about {pageValue}, in the {ahrefs} of {marketers} marketers ({pageYear}). We count one page a week, though we write up to {weekPages}.",
  "offer.stack.how.watch": "Tracking in ChatGPT and Google: {watchValue} a month, {otterly}’s Lite plan.",
  "offer.stack.how.check": "A site check: from {checkLow}, about {checkValue} ({webfx}).",
  "offer.stack.how.extras": "A founder hour: {hourUsd}, about {extrasValue} ({ahrefs}).",
  "offer.card.save.title": "Save {yearSaving} Every Year You Stay",
  "offer.extras.value": "{extrasValue}, once",
  "offer.extras.line": "The Founder’s Extras, for the first {places}. A setup call, your report explained on video, check-ins and a direct line.",
  "offer.extras.left": "{left} of {places} left",
  "offer.extras.gone": "All {places} founding places are taken. Everything else here is still included.",
  "landing.hero.offer.part": "Your part: one line in your domain settings",
  // FAQ entries on Pricing: one website, the founder places (launch only).
  "pricing.faq.sites.q": "Does one plan cover more than one website?",
  "pricing.faq.sites.a": "Each plan covers one website and up to {weekPages} pages a week.",
  "pricing.faq.places.q": "Who gets the founder’s extras?",
  "pricing.faq.places.a": "The first {places} customers who start by {endsOn}. The founder connects your site with you on a {callMinutes}-minute call.\nHe explains your report on video within a day. He checks in after two weeks and after a month, and answers your email himself.\nEveryone who starts by then keeps {price} a month.",
  "mail.offer.price": "{price} a month, not {listPrice}, if you start by {endsOn}",
  "mail.offer.plain": "{price} a month, everything included",
  "library.checked.sites": "Checked on {date}: {sites}.",
  "library.checked.at": "Checked on {date}.",
  "library.from": "Facts from {sites}.",
}) satisfies CopyPartition;
