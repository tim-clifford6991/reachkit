// BUILD §2.5 — the offer's sentences.
// The four `offer.cadence.*`/`offer.veto.*` keys carry a `value` slot, supplied
// by `offerTerms()` and never written into the sentence here.
import type { CopyPartition } from "../registry.ts";

export const OFFER_COPY = Object.freeze({
  "price.interval": "a month",
  // The control carries the price a checkout started now is sold, through its slot.
  "offer.start.priced": "Start Now for {price}",

  // The plan's own name, which §4.7's Billing card states beside the price. One
  // key, because there is one plan. It sits in this partition rather than in
  // `settings.*` because it is a public product fact the price surfaces state,
  // not a sentence about one customer's account.
  "plan.single": "Up to {weekPages} new pages a week",
  // The second monthly line of a business with no website, on Stripe's page, its invoice, the Billing card and the paid mail.
  "plan.site": "Your website, built and hosted",
  // Beside Subscribe on that business's checkout.
  "offer.site.lines": "{price} a month for your pages and {sitePrice} a month for your website.",
  "offer.site.guarantee": "Reply to any email for your first payment back, less a name we’ve already bought.",
  "offer.site.name": "Your name costs {first} today, then {later} a year at today’s price.",
  // Alone where they start again, since that checkout sells no name.
  "offer.site.name.years": "Your name’s later years are charged to this card without notice, at twice our cost.",
  "offer.site.name.refund": "Once we’ve bought the name, its price isn’t refunded. If we can’t buy it, choose another or get everything back.",
  // The name's own line on Stripe's page.
  "offer.site.name.product": "{name}, first year",
  "offer.site.name.later": "Then {later} a year, at today’s price.",

  // What the offer says when the vendor refuses to open checkout.
  "offer.checkout.refused": "We couldn’t start checkout. Try again in a moment.",
  // The visitor's network is past the checkout limit, which is counted per clock hour.
  "offer.checkout.refused.limit": "Your network has started too many checkouts this hour. Checkout works again within the hour, or now on another connection, like mobile data.",
  "offer.checkout.refused.sold": "We can’t start checkout for this website. If it’s yours and you already use ReachKit, sign in.",
  // The words of the line above that lead to the sign-in page.
  "offer.checkout.refused.sold.link": "sign in",

  // The launch offer: every figure and date is a slot from `constants/offer.ts` and `account/offer/launch.ts`.
  "offer.name.launch": "Founding {places} Launch",
  // The offer banner's one line: the tag (its date without script), the message, which a phone starts at the price, and the ask.
  "offer.banner.left": "{left} left",
  "offer.banner.ends-on": "Ends {endsOn}",
  "offer.banner.lead": "Get found and mentioned by AI for",
  "offer.banner.line": "{price} a month, not {listPrice}:",
  "offer.banner.claim": "Claim your place",
  "offer.banner.standard": "Standard price {listPrice}, now",
  "offer.banner.price": "{price} a month.",
  "offer.banner.timer": "Ends {endsOn}, 23:59 UTC",
  "offer.banner.act": "Enter Your Website",
  "offer.banner.label": "Offer",
  "offer.clock.days": "d",
  "offer.clock.hours": "h",
  "offer.clock.minutes": "m",
  "offer.clock.seconds": "s",
  "offer.guarantee.title": "{guaranteeDays}-Day Worth-It Guarantee",
  "offer.guarantee.line": "Full refund. Keep a copy of every page we wrote.",
  "offer.guarantee.how": "Reply to any email for a full refund. Keep a copy of every page we wrote.",
  "pricing.faq.refund.q": "Can I get my money back?",
  "pricing.faq.refund.a": "Yes, within {guaranteeDays} days: reply to any email for a full refund. Keep a copy of every page we wrote.\nOnly a web address we’ve already bought for you isn’t refunded.",
  "offer.before.own": "See pages ReachKit wrote for its own site",
  // A launch customer's Settings › Billing rows and setup's help line; the line's help half is for every buyer.
  "offer.billing.spot": "Launch customer",
  "offer.billing.lock": "Your price stays {price} a month while this subscription runs.",
  "offer.billing.lock.site": "Your pages stay {price} a month while this subscription runs.",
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
  "offer.band.launch": "The Founding {places} Get Found Launch",
  "offer.band.standing": "Get Found Autopilot",
  "offer.week": "First Pages in Week 1, Once Your Site Is Connected.",
  /** Under Start: what follows payment, true with a scan behind it or none. */
  "offer.next": "After you pay, confirm your website and paste one line into your domain settings.",
  "offer.work": "We Do the Work. Every Week.",
  "offer.tile.write": "We Write",
  "offer.tile.write.line": "Up to {weekPages} new pages a week.",
  "offer.tile.publish": "We Publish",
  "offer.tile.publish.line": "On your own web address.",
  "offer.tile.track": "We Track",
  "offer.tile.track.line": "Google and AI answers, every week. We ask ChatGPT and Google’s AI.",
  "offer.tile.report": "We Report",
  "offer.tile.report.line": "What went live, and how it is doing. Every Monday.",
  "offer.say": "Edit or stop any page.",
  "offer.bonuses": "{count} Founder Bonuses. First {places} Only.",
  "offer.bonus.call": "Setup Call, Done With You",
  "offer.bonus.call.line": "{callMinutes} minutes. You’re connected.",
  "offer.bonus.checkins": "Day-{firstCheckIn} and Day-{lastCheckIn} Check-Ins",
  "offer.bonus.checkins.line": "The founder reviews your pages.",
  "offer.bonus.direct": "The Founder’s Direct Line",
  "offer.bonus.direct.line": "He answers you himself.",
  "offer.price.off.said": "{percentOff}% off",
  // The landing's price band and the scan wait's teaser (board OfferPhone); the teaser's clock is named for the offer, never the scan.
  "offer.locked.ends": "Ends {endsOn}. Locked while you stay.",
  "offer.places.left": "Only {left} of {places} Founding Places Left",
  // While no founding place is taken yet.
  "offer.places.all": "Only {places} Founding Places. Never More.",
  "offer.places.gone": "Founding places: all taken. {price} still open.",
  // The asks a public page sets between its sections (`(public)/_offer/`).
  "ask.guarantee.short": "{guaranteeDays}-day money back. Keep a copy of every page we wrote.",
  "ask.guarantee.heading": "Worth It, or Your Money Back",
  "ask.guarantee.line": "Reply to any email within {guaranteeDays} days. Full refund, and you keep a copy of every page.",
  "ask.band.heading": "Get Found. We Do the Work",
  "ask.band.line": "You paste one line. We write your pages and put them live.",
  // The words of `offer.free` the report links to its first page.
  "offer.free.link": "first page",
  // Pricing's questions, drawn in the launch only.
  "pricing.faq.rise.q": "Why does the price go up?",
  "pricing.faq.rise.a.launch": "{listPrice} is the standard price. We’re new, so early customers pay less and keep it.",
  "pricing.faq.return.q": "When does the {price} offer end?",
  "pricing.faq.return.a": "On {endsOn}.\nStart by then and keep {price} while you stay.",
  // Under Pricing's questions: the way to the ones about the work, which How it works answers.
  "pricing.faq.more": "See More Questions and Answers",
  // FAQ entry on Pricing: one website.
  "pricing.faq.sites.q": "Does one plan cover more than one website?",
  "pricing.faq.sites.a": "Each plan covers one website and up to {weekPages} new pages a week.",
  "mail.offer.price": "{price} a month, not {listPrice}, if you start by {endsOn}",
  "mail.offer.plain": "{price} a month, everything included",
  // The launch's two deadline mails; `{endsAt}` is `mail.deadline.endsAt`.
  "mail.deadline.endsAt": "{endsOn}, 23:59 UTC",
  // The inbox line of the three-days and last-day mails.
  "mail.deadline.preheader": "Ends {endsAt}.",
  "mail.deadline.three.subject": "3 days left for {price}",
  "mail.deadline.three.body.2": "After that it is {listPrice} a month. Start now and save {yearSaving} every year you stay.",
  "mail.deadline.last.subject": "{price} a month ends {endsOn}",
  "mail.deadline.last.body.1": "{endsOn} is the last day to get {price} a month for {domain}.",
  "mail.deadline.last.body.2": "After that it is {listPrice} a month. That is {saving} more, every month you stay.",
  "mail.deadline.three.heading": "{days} Days Left for {price}",
  "mail.deadline.last.heading": "{price} a Month Ends {endsOn}",
  // A Checkout from the lead's report was opened or expired and not paid; it names the domain, never who opened it.
  "mail.nurture.reason.checkout.title": "Checkout Wasn’t Finished",
  "mail.nurture.reason.checkout.line": "Checkout for {domain} was opened and not paid. Nothing was charged.",
  "mail.nurture.reason.checkout.page": "Your free page for “{search}” is written. Start, and we put it live, plus up to {weekPages} new pages a week.",
  "mail.nurture.reason.checkout.reply": "Something stopped you? Reply to this mail, and we read it ourselves.",
  "mail.nurture.subject.checkout": "{domain}: checkout not finished",
  "mail.nurture.preheader.checkout": "Nothing was charged. Reply with any question, and we answer it ourselves.",
  "mail.cancellation.launchPrice": "Your {price} launch price ends with this subscription on {accessEndsOn}.",
  "mail.cancellation.resume.keep": "To keep your price, resume before {accessEndsOn}.",
  "mail.reason.deadline": "Sent because you scanned {domain}. One of up to {touches} short notes.",
  "library.checked.sites": "Checked on {date}: {sites}.",
  "library.checked.at": "Checked on {date}.",
  "library.from": "Facts from {sites}.",
}) satisfies CopyPartition;
