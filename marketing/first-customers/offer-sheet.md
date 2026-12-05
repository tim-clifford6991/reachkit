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

We write the pages and put them live on your site, up to 7 a week. Your part: one line in your
domain settings. You never write a word.

**What You Get Every Month**

| | Cost elsewhere |
|---|---|
| Up to 7 pages a week, written and put live on your site | €508 a month |
| ChatGPT and Google checked every Monday, for you and up to 5 competitors | €29 a month |
| Your whole site checked, with a fix for each problem | €90, once |
| A Monday email: what went live and what's next | |
| Edit or stop any page before it goes live | |

**€537 of work every month, for €49.**

**The Founder's Extras, for the first 20.** A setup call, your report explained on video, check-ins
and a direct line. (€67, once)

**Save €360 Every Year You Stay**

**€49 a month.** Yours for as long as you stay. New customers pay €79 from 16 Jan 2027.
Start by 23:59 UTC on 15 Jan 2027.

**Start Now for €49 a Month:** https://reachkit.app/scan/{domain}

> **30-Day Worth-It Guarantee.** Not worth it in 30 days? Reply to any email for your money back.

Cancel any time. Setup is one line in your domain settings.

Tim, founder · hello@reachkit.app

<small>How we value the work: from what each part costs elsewhere, at the low end. A page: $131,
about €117, counted at one page a week. It is the average AI-written post in an Ahrefs survey of
879 marketers (2025). Tracking in ChatGPT and Google: €29 a month, Otterly.AI's Lite plan. A site check: from
$101, about €90 (WebFX). A founder hour: $75, about €67 (Ahrefs).</small>

---

## Evidence (every line above, live on production, `/pricing` read 2026-12-05 after #3700)

| Line | Source (`src/lib/presentation/copy/keys/offer.ts` unless named) |
|---|---|
| Name and long form | `offer.name` (`:61`); `offer.md` › *Naming convention* |
| "We write the pages … up to 7 a week." | `landing.subline` (`report.ts:500`) |
| "Your part: one line in your domain settings" | `landing.hero.offer.part` (`:118`) |
| The five rows and their values | `offer.stack.*` (`:96-103`); `pricing.plan.mail` (`chrome.ts:71`); `offer.pricing.veto` (`:43`) |
| €537 of work every month, for €49 | `offer.stack.total` (`:104`); `VALUE_SLOTS` (`src/app/(public)/scan/[domain]/_modules/offer-stack.tsx`) |
| How we value the work | `offer.stack.how.*` (`:105-110`), a closed fold-out on the card; `price-anchors.md` |
| The Founder's Extras, first 20, never reopened | `offer.extras.line`, `.value` (`:114-115`); `pricing.faq.places.a` (`:123`); `OFFER_PLACES` (`constants/offer.ts:10`) |
| Save €360 Every Year You Stay | `offer.card.save.title` (`:111`); Terms §4 *Launch price lock* |
| Yours for as long as you stay; €79 for new customers from 16 Jan 2027 | `offer.card.now.desc` (`:71`); `LIST_PRICE_EUR_CENTS` (`src/lib/config/constants/offer.ts:6`) |
| Start by 23:59 UTC on 15 Jan 2027 | `offer.card.until` (`:73`) |
| Start Now for €49 a Month | `offer.start.priced` (`:40`) |
| 30-Day Worth-It Guarantee | `offer.guarantee.*` (`:74-75`); `GUARANTEE_DAYS`; Terms §4 |
| Cancel any time. Setup is one line in your domain settings. | `pricing.plan.cancel` (`chrome.ts:72`) |

Not on the sheet: a page a day, any ranking or "live in N days" promise, "was", a percentage, €79
struck through, a guessed count of places, any customer name or result (there are none yet).
