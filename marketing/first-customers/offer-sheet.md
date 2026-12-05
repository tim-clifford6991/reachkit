# R5: The Get Found Launch offer sheet (one page)

**Use:** one to one. Send it after a walkthrough or share it on a call. Every figure on it is the
one `/pricing` prints, with the same sources. **Audience:** an owner who has run their free scan.
**Message:** get found on Google and AI: €537 of work every month, for €49. **Call to action:**
Start Now for €49 a Month, from their report.

**Valid until 23:59 UTC on 15 Jan 2027.** After that, do not send this sheet. A sheet for the €79
price is a new resource.

## Owner to do

- [ ] Fill `{domain}` and `{category}` before each send. Before you send, open `/pricing`: if it
      shows "{left} of 20 left", copy that line under the extras; if it shows "All 20 founder places
      are taken", delete the extras block and keep the rest.
- [ ] Export as a PDF (or a private doc) if you send it as a file.
- [ ] After they pay, confirm the terms in a plain mail by hand (`setup-call.md` › After the call).

---

## The sheet (copy below the line into the PDF)

### Get Found Launch: €49 a month, start by 23:59 UTC on 15 Jan 2027

**When your buyers ask Google or ChatGPT about {category}, they should hear your name.**

Every week we write and publish pages that help buyers find you. Setup takes about 10 minutes, then
it runs on its own. You never write a word.

**What You Get Every Month**

| | Cost elsewhere |
|---|---|
| **Pages Written and Published for You.** Up to 7 pages a week, new or updated, live on your site | €508 a month¹ |
| **Google and AI Answers, Watched Weekly.** Every Monday we watch Google, AI answers and up to 5 competitors | €29 a month² |
| **Your Whole Site Checked.** We list each problem with its fix, and check again every Monday | €90, once³ |
| Also included: a Monday email with what went live and what's next · 24 hours to stop any page before it goes live · download all your pages any time | |

**€537 of work every month, for €49.**

**Save €360 Every Year You Stay**

Start by 15 Jan 2027 and lock in **€49 a month**: €30 less than the **€79 a month new customers pay
from 16 Jan 2027**, and it never goes up. We're launching, and our first customers help shape
ReachKit. That's why they keep this price.

**The Founder's Extras, for the first 20 customers** (€67, once⁴)

- **Founder Setup Call.** We connect your site with you on a 15-minute call.
- **Your Report, Explained.** I explain your report on video, within a day of starting.
- **Founder Check-ins.** I check in with you after two weeks and after a month.
- **Founder Direct Line.** Email me directly, any time.

I do each one myself, so places stop at 20, and a place is never reopened.

> **30-Day Worth-It Guarantee**
>
> Not worth it to you in your first 30 days? Reply to any of our emails and we refund your first
> payment in full. You keep a download of every page we wrote.

Start now and your first pages go live in week 1. Offer ends 23:59 UTC on 15 Jan 2027, and that
date won't move.

**Start Now for €49 a Month:** https://reachkit.app/scan/{domain}

Tim, founder · hello@reachkit.app

<small>¹ Ahrefs survey of 879 marketers, 2025: an AI-written post costs $131 on average. That's €117
a page, counted at one page a week. ² Otterly.AI's Lite plan for AI answer tracking, before tax, read
4 Dec 2026. ³ A site audit commonly costs $101 to $750; we use the low end. WebFX survey of 250 US
businesses. ⁴ One founder hour at $75, the low end of the most common fee. Ahrefs survey of 439
providers, 2024. Dollar prices are shown in euros at 1.1206 dollars to the euro.</small>

---

## Evidence (every line above, live on production, `/pricing` read 2026-12-05)

| Line | Source (`src/lib/presentation/copy/keys/offer.ts` unless named) |
|---|---|
| Name and long form | `offer.name` (`:61`); `offer.md` › *Naming convention* |
| "Every week we write and publish pages … then it runs on its own." | `offer.card.lead` (`:107`) |
| The three items, their lines and values; "Also included" | `offer.stack.*` (`:108-122`); `pricing.plan.mail` (`chrome.ts:71`); `offer.pricing.veto` (`:43`); `offer.before.export` (`:87`) |
| €537 of work every month, for €49 | `offer.stack.total` (`:123`); `VALUE_SLOTS` (`src/app/(public)/scan/[domain]/_modules/offer-stack.tsx:22-40`) |
| Save €360 Every Year You Stay; €30 less; never goes up | `offer.card.save.title` (`:124`); `offer.card.now.desc` (`:74`); Terms §4 *Launch price lock* |
| €79 for new customers from 16 Jan 2027 | `offer.card.later.*` (`:75-77`); `LIST_PRICE_EUR_CENTS` (`src/lib/config/constants/offer.ts:6`) |
| Why | `offer.card.why` (`:78`) |
| The Founder's Extras, first 20, never reopened | `offer.extras.*` (`:129-145`); `pricing.faq.places.a` (`:156`); `OFFER_PLACES`, `OFFER_CALL_MINUTES`, `OFFER_CHECKIN_DAYS`, `OFFER_VIDEO_DAYS` (`constants/offer.ts:10-18`) |
| 30-Day Worth-It Guarantee | `offer.guarantee.*` (`:80-82`); `GUARANTEE_DAYS`; Terms §4 |
| First pages live in week 1; the date won't move | `offer.card.start.now` (`:127`); `offer.card.until` (`:79`) |
| Start Now for €49 a Month | `offer.start.priced` (`:40`) |
| The footnotes | `offer.stack.source.*` (`:147-151`); `price-anchors.md` |

Not on the sheet: a page a day, any ranking or "live in N days" promise, "was", a percentage, €79
struck through, a guessed count of places, any customer name or result (there are none yet).
