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
  // The control carries the price a checkout started now is sold, through its slot.
  "offer.start.priced": "Start Now for {price}",


  // 2026-09-06, issue #34: the plan's own name, which §4.7's Billing card
  // states beside the price. One key, because there is one plan and no
  // upgrade, downgrade, annual billing, seat or add-on to name a second
  // (REQ-022 c3, REQ-076's non-goal). It sits in this partition rather than
  // in `settings.*` because it is the same public product fact the price
  // surfaces state, not a sentence about one customer's account —
  // REQ-097's own non-goal draws that line.
  "plan.single": "Up to {weekPages} new pages a week",

  // 2026-09-13, issue #624: what the offer says when the vendor refuses to
  // open checkout. The approved set draws no refused state on S4.
  "offer.checkout.refused": "We couldn’t start checkout. Try again in a moment.",
  // The visitor's network is past the checkout limit, which is counted per clock hour.
  "offer.checkout.refused.limit": "Your network has started too many checkouts this hour. Checkout works again within the hour, or now on another connection, like mobile data.",

  // The launch offer: every figure and date is a slot from `constants/offer.ts` and `account/offer/launch.ts`.
  "offer.name.launch": "Founding {places} Launch",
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
  "offer.banner.places": "Only {left} of {places} places left",
  "offer.clock.days": "d",
  "offer.clock.hours": "h",
  "offer.clock.minutes": "m",
  "offer.clock.seconds": "s",
  "offer.guarantee.title": "{guaranteeDays}-Day Worth-It Guarantee",
  "offer.guarantee.line": "Full refund. Keep every page we wrote.",
  "offer.guarantee.how": "Reply to any email for a full refund. Keep every page we wrote.",
  "pricing.faq.refund.q": "Can I get my money back?",
  "pricing.faq.refund.a": "Yes, within {guaranteeDays} days: reply to any email for a full refund. Keep every page we wrote.",
  "offer.before.own": "See pages ReachKit wrote for its own site",
  // Under Start on /pricing and how-it-works: the scan field for anyone not ready to start.
  "pricing.scan.first": "Not sure yet? See your free report first.",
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
  "offer.restart.note": "You land back on your account, with your site and settings as you left them.",
  "offer.setup.place.call": "Next: your {callMinutes}-minute setup call.",
  "offer.setup.place.reply": "Email {address} with two times that suit you, and the founder confirms one.",
  "offer.setup.help.all": "Stuck? Email us at {address} and we’ll help you finish.",
  "offer.setup.late": "You keep the full plan and the {guaranteeDays}-Day Worth-It Guarantee. The founding places filled up just before you started.",
  "offer.billing.place": "Founding place {place} of {places}",
  "offer.setup.book": "Book My Setup Call",
  // The price a lead or former customer is offered at send time: the launch price before the end, the plain one after.
  // The offer card (boards OfferCard, OfferCardStates): the sale's name, what we do, the founder bonuses, then the price panel.
  // `{avatar}` is the one part a segment page sets, with its trailing space; `{days}` is the guarantee's month.
  "offer.band.launch": "The Founding {places} {avatar}Get Found Launch",
  "offer.band.standing": "{avatar}Get Found Autopilot",
  "offer.week": "First Pages in Week 1, Once Your Site Is Connected.",
  "offer.work": "We Do the Work. Every Week.",
  "offer.tile.eyebrow": "With ReachKit",
  "offer.tile.write": "We Write",
  "offer.tile.write.1": "Up to {weekPages} new pages a week",
  "offer.tile.write.2": "From facts on your own site",
  "offer.tile.write.3": "Linked to your other pages",
  "offer.tile.publish": "We Publish",
  "offer.tile.publish.1": "On your own site",
  "offer.tile.publish.2": "One line of setup",
  "offer.tile.publish.3": "Google told every time",
  "offer.tile.track": "We Track",
  "offer.tile.track.1": "ChatGPT and Google AI weekly",
  "offer.tile.track.2": "{answers} AI answers checked weekly",
  "offer.tile.track.3": "Up to {searches} searches, {competitors} competitors",
  "offer.tile.report": "We Report",
  "offer.tile.report.1": "Checked every Monday",
  "offer.tile.report.2": "A weekly email",
  "offer.tile.report.3": "Fixes for your own site",
  "offer.say": "Edit or stop any page. Your site, your say.",
  "offer.agency": "Agencies charge {fee} a month for this.",
  "offer.agency.source": "Ahrefs, {providers} providers, {year}.",
  "offer.bonuses": "{count} Founder Bonuses. First {places} Only.",
  "offer.bonus.call": "Setup Call, Done With You",
  "offer.bonus.call.line": "{callMinutes} minutes. You’re connected.",
  "offer.bonus.video": "Your Report on Video",
  "offer.bonus.video.line": "In {videoHours} hours.",
  "offer.bonus.checkins": "Day-{firstCheckIn} and Day-{lastCheckIn} Check-Ins",
  "offer.bonus.checkins.line": "The founder reviews your pages.",
  "offer.bonus.direct": "The Founder’s Direct Line",
  "offer.bonus.direct.line": "He answers you himself.",
  "offer.bonuses.why": "Why {places}? The founder does each bonus himself.\n{places} is enough for our first case study.",
  "offer.price.standard": "Standard price",
  "offer.price.off": "−{percentOff}%",
  "offer.price.off.said": "{percentOff}% off",
  "offer.locked": "Locked while you stay.",
  // The landing's price band and the scan wait's teaser (board OfferPhone); the teaser's clock is named for the offer, never the scan.
  "offer.locked.never": "Locked while you stay. Never again after {endsOn}.",
  "offer.teaser": "{price} a Month, Locked. Offer Ends {endsOn}",
  "offer.teaser.standing": "{price} a Month, Locked While You Stay",
  "offer.teaser.ends": "Up to {weekPages} New Pages a Week. Ends in:",
  "offer.teaser.timer": "Offer ends {endsOn}, 23:59 UTC",
  "offer.save": "Save {yearSaving} a Year. Every Year.",
  "offer.ends": "Ends {endsOn}. Never again.",
  "offer.ends.last": "Last hours. Then never again.",
  "offer.places.left": "Only {left} of {places} Founding Places Left",
  // While no founding place is taken yet.
  "offer.places.all": "Only {places} Founding Places. Never More.",
  "offer.places.gone": "Founding places: all taken. {price} still open.",
  // The asks a public page sets between its sections (`(public)/_offer/`).
  "ask.guarantee.short": "{guaranteeDays}-day money back. Keep every page we wrote.",
  "ask.guarantee.heading": "Worth It, or Your Money Back",
  "ask.score.heading": "What’s Your Visibility Score?",
  "ask.score.line": "One number, 0 to 100, for how easy you are to find.",
  "ask.score.start": "Ready now? Skip the scan and start.",
  "ask.doors.heading": "Two Ways to Start",
  "ask.doors.scan.eyebrow": "Free · under a minute",
  "ask.doors.scan.title": "See Where You Stand",
  "ask.doors.scan.score": "Your Visibility Score",
  "ask.doors.scan.rivals": "Who buyers find instead of you",
  "ask.doors.scan.page": "Your first page, written free",
  "ask.doors.start.eyebrow": "{price} a month · ends {endsOn}",
  "ask.doors.start.eyebrow.standing": "{price} a month",
  "ask.doors.start.title": "Have Us Do the Work",
  "ask.doors.start.pages": "Up to {weekPages} new pages a week, live on your site",
  "ask.band.heading": "Get Found. We Do the Work",
  "ask.band.line": "You paste one line. We write your pages and put them live.",
  "tools.ask.heading": "Get Your Pages Done for You",
  "scans.ask.heading": "A Score Won’t Write Your Pages",
  "tools.ask.page.heading": "Now Let Us Write the Pages",
  "tools.ask.page.line": "A tidy page still has to be found. We write up to {weekPages} new pages a week.",
  "offer.free": "Free before you pay: your report and first page.",
  // The words of `offer.free` the report links to its first page.
  "offer.free.link": "first page",
  // Pricing's questions, drawn in the launch only.
  "pricing.faq.rise.q": "Why does the price go up?",
  "pricing.faq.rise.a.launch": "{standardPrice} is the standard price. We’re new, so early customers pay less and keep it.",
  "pricing.faq.return.q": "Will {price} come back?",
  "pricing.faq.return.a": "No. After {endsOn}, never again.\nStart by then and keep {price} while you stay.",
  "pricing.faq.places.q": "What do founding places get?",
  "pricing.faq.places.a": "Four founder bonuses: a setup call, your report on video, two check-ins, his direct email.\nOnly {places}. He does each one himself.",
  // FAQ entry on Pricing: one website.
  "pricing.faq.sites.q": "Does one plan cover more than one website?",
  "pricing.faq.sites.a": "Each plan covers one website and up to {weekPages} new pages a week.",
  "mail.offer.price": "{price} a month, not {listPrice}, if you start by {endsOn}",
  "mail.offer.plain": "{price} a month, everything included",
  // The launch's three deadline mails; `{endsAt}` is `mail.deadline.endsAt`, and the places lines are read at send.
  "mail.deadline.endsAt": "{endsOn}, 23:59 UTC",
  "mail.deadline.open.subject": "{price}, not {listPrice}, until {endsOn}",
  "mail.deadline.open.body.1": "We write up to {weekPages} new pages a week for {domain} and put them live.",
  "mail.deadline.open.body.3": "The first {places} to start get four founder bonuses.",
  "mail.deadline.three.subject": "3 days left for {price}",
  "mail.deadline.three.preheader": "Ends {endsAt}. After that, {price} never comes back.",
  "mail.deadline.three.body.2": "After that it is {listPrice} a month. Start now and save {yearSaving} every year you stay.",
  "mail.deadline.last.subject": "Last day for {price}",
  "mail.deadline.last.preheader": "Ends {endsAt}. Then never again.",
  "mail.deadline.last.body.1": "Today is the last day to keep {price} a month for {domain}.",
  "mail.deadline.last.body.2": "After today it is {listPrice} a month. That is {saving} more, every month you stay.",
  "mail.deadline.open.heading": "Lock In {price} a Month",
  "mail.deadline.three.heading": "{days} Days Left for {price}",
  "mail.deadline.last.heading": "Last Chance at {price}",
  // A selling note's deadline as text worked out at send: `{days}` counts UTC days to the end, both ends counted.
  "mail.deadline.left": "{days} days left. Ends {endsAt}.",
  "mail.deadline.left.last": "Last day. Ends {endsAt}.",
  // The selling mails' clock image: its alt names the end once, and once the sale is over the image says what is true now.
  "mail.clock.alt": "Time left until {endsOn}, 23:59 UTC",
  "mail.clock.ended": "Ended {endsOn}, 23:59 UTC. Now {listPrice} a month.",
  // The follow-ups' reasons, each read from the lead's own report at send, and the fallback's headings where none was read.
  "mail.note.page.heading": "Your Page Is Written, Not Live",
  "mail.note.page.reason": "Buyers search “{search}” {volume} times a month. No page of yours answers it.",
  "mail.note.page.reason.unmeasured": "No page of yours answers “{search}”. This one does.",
  "mail.note.page.after": "Start now and we put it live, plus up to {weekPages} new pages a week.",
  "mail.note.rival.heading": "AI Links {competitor} More Than You",
  "mail.note.rival.after": "Give AI your pages to link to. We write up to {weekPages} new ones a week.",
  "mail.note.missing.heading": "Your Site Is Missing {n} Pages",
  "mail.note.missing.body": "Buyers search for these. No page of yours answers them.",
  "mail.note.missing.after": "Start now and we write them, up to {weekPages} a week, and put them live.",
  "mail.note.row.weWrite": "We write it",
  "mail.note.last": "This is our last note. You paste one line into your domain settings; we do the rest.",
  // A Checkout from the lead's report was opened or expired and not paid; it names the domain, never who opened it.
  "mail.nurture.reason.checkout.title": "Checkout Wasn’t Finished",
  "mail.nurture.reason.checkout.line": "Checkout for {domain} was opened and not paid. Nothing was charged.",
  "mail.nurture.reason.checkout.page": "Your free page for “{search}” is written. Start, and we put it live, plus up to {weekPages} new pages a week.",
  "mail.nurture.reason.checkout.reply": "Something stopped you? Reply to this mail, and we read it ourselves.",
  "mail.nurture.subject.checkout": "{domain}: checkout not finished",
  "mail.nurture.subject.checkout.last": "Last note: {domain} checkout not finished",
  "mail.nurture.preheader.checkout": "Nothing was charged. Reply with any question, and we answer it ourselves.",
  // The last note goes from the founder, so it says "I".
  "mail.nurture.preheader.checkout.last": "Nothing was charged. Reply with any question, and I answer it myself.",
  "mail.nurture.heading.1": "Your Other Missing Pages",
  "mail.nurture.heading.2": "Who AI Mentions Instead of You",
  "mail.nurture.heading.3": "Last Note: Pages Done for You",
  "mail.deadline.places": "{left} of {places} founder bonus places were left when we sent this.",
  "mail.deadline.places.gone": "Founding places: all taken. {price} still open.",
  // The nurture notes' inbox lines and the cancellation mail's loss lines, here because `mail.ts` is over its line cap.
  "mail.nurture.preheader.1": "Each answers a search your buyers make today. We write them and put them live.",
  "mail.nurture.preheader.2": "Your report for {domain} shows them. Each page we write answers a search they win.",
  "mail.nurture.preheader.3.launch": "One line in your domain settings; we do the rest. {price} ends {endsOn}, then never again.",
  "mail.nurture.preheader.3": "One line in your domain settings. We do the rest, every week.",
  "mail.cancellation.launchPrice": "Your {price} launch price ends with this subscription on {accessEndsOn}. After {endsOn}, it never comes back.",
  "mail.cancellation.launchPrice.standing": "Your {price} launch price ends with this subscription on {accessEndsOn}. It never comes back.",
  "mail.cancellation.resume.keep": "To keep it, press Resume My Subscription in Settings › Account before {accessEndsOn}.",
  "mail.reason.deadline": "Sent because you scanned {domain}. One of up to {touches} short notes.",
  "library.checked.sites": "Checked on {date}: {sites}.",
  "library.checked.at": "Checked on {date}.",
  "library.from": "Facts from {sites}.",
}) satisfies CopyPartition;
