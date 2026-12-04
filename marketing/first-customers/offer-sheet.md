# R5: The Get Found Launch offer sheet (one page, private)

**Use:** one to one only. Send it after a walkthrough or share it on a call. It is never posted,
never put on a public page and never linked from reachkit.app, because it names what another
vendor charges (`price-anchors.md` A3). **Audience:** an owner who has run their free scan.
**Message:** your pages, live on your own site every week, at the launch price. **Call to
action:** book 15 minutes or start from your report.

**Valid until 23:59 UTC on 15 Jan 2027.** After that, do not send this sheet. A sheet for the €79
list price is a new resource.

## Owner to do

- [ ] Fill `{booking}` (R7) and `{domain}` before each send. Until the booking link exists, replace
      the booking line with "reply to this message and we'll find 15 minutes".
- [ ] Export as a PDF (or a private doc) if you send it as a file.
- [ ] Re-check the three anchors before the first send (`price-anchors.md`).
- [ ] After they pay, confirm the terms in a plain mail by hand (`setup-call.md` › After the call).

---

## The sheet (copy below the line into the PDF)

### Get Found Launch: €49 a month, start by 23:59 UTC on 15 Jan 2027

**When your buyers ask Google or ChatGPT about {category}, they should hear your name.**

ReachKit researches your market every Monday, then writes pages that answer what your buyers ask,
and publishes them on your own website. You don't write a word.

**What you get**

| | What it would cost elsewhere |
|---|---|
| Up to 7 pages a week, new or updated, written by AI from facts on your own site and published there | In one survey of 213 freelance writers (data from about 2021), the most common rate for a 1,500-word post was $250–399 |
| Where your pages sit in Google, and which ones Google's AI and ChatGPT link to, every week | One AI-answer tracker charges €29 to €489 a month before tax, and writes nothing |
| Up to 5 competitors watched every week | (included above) |
| Your whole site checked for problems, with the fix for each (an automated check) | In an SEO agency's survey of 250 US businesses, 43% paid $101–750 for an audit |
| An email every Monday: what went live and how your pages are doing | |
| Each page waits 24 hours before it goes live. Edit it, stop it, or do nothing | |
| Set up in about 10 minutes, or we do it with you on a call | |

**Also for launch customers** (start by 15 Jan 2027)

- A video of your report from me, within a day of starting
- I check in with you after two weeks and after a month
- Email me directly, any time

**€49 a month if you start by 23:59 UTC on 15 Jan 2027, and it stays €49 for as long as you
stay. New customers pay €79 a month from 16 Jan 2027. One plan. Cancel any time from Settings.**

Why: we're launching. Our first customers shape ReachKit, so they keep this price and get my time.
The date won't move.

> **30-Day Money Back**
>
> Not worth it to you in your first 30 days? Reply to any of our emails and we refund your first
> payment in full. You can read your report and first page before you pay, and download all your
> pages any time.

**Next step:** book 15 minutes: {booking}, or start from your report:
https://reachkit.app/scan/{domain}

Tim, founder · hello@reachkit.app

---

## Evidence (every line above, live on production on 2026-12-04)

| Line | Source |
|---|---|
| Up to 7 pages a week, new or updated | `offer.cadence.page` (`offer.ts:34`); `landing.plan.pages` (`landing.ts:46`); SPEC §1 *The pace* |
| Written from facts on your own site | `offer.found.line` (`offer.ts:42`); `setup.business.assurance` (`setup.ts:371`) |
| Google, Google's AI and ChatGPT tracking | `landing.plan.tracking.line` (`landing.ts:57`) |
| Up to 5 competitors weekly | `landing.plan.rivals` with `.line` (`landing.ts:52-53`) |
| Site checked, fix for each | `landing.plan.site.line` (`landing.ts:55`) |
| Monday email | `offer.cadence.movement` (`offer.ts:35`) |
| 24 hours, edit, stop or do nothing | `landing.plan.control.line` (`landing.ts:61`); Terms §5 |
| Set up in about 10 minutes, or on a call | `offer.promise.call` (`offer.ts:109`); `setup.step.time` (`setup.ts:322`) |
| Launch extras | `offer.card.video`, `.checkins`, `.email` (`offer.ts:102-104`); `founderDates` (`src/lib/config/constants/offer.ts:16`) |
| €49 kept, €79 for new customers from 16 Jan 2027, 23:59 UTC, date won't move | `offer.card.now.desc`, `offer.card.later.line`, `offer.card.until` (`offer.ts:96-100`); `LAUNCH_ENDS_AT`, `LIST_PRICE_EUR_CENTS` (`constants/offer.ts:4-6`); Terms §4 *Launch price lock*; `/pricing` read 2026-12-04 |
| Why | `offer.card.why` (`offer.ts:99`) |
| 30-Day Money Back | `offer.guarantee.title`, `.line` (`offer.ts:105-106`); `GUARANTEE_DAYS` (`constants/offer.ts:8`); Terms §4 |
| Read before you pay, download any time | `offer.before.read`, `offer.before.export` (`offer.ts:111-112`) |
| Cancel any time from Settings | `pricing.plan.cancel` (`chrome.ts:75`) |
| Price anchors | `price-anchors.md` A1, A3, A5, worded so each is true as said. A3 names a vendor, so the sheet stays one to one |

Not on the sheet, on purpose: a page a day (SPEC §1 *The pace*), any ranking, mention or "live in N
days" promise, a saving figure or percentage, €79 struck through, WordPress publishing (off on
production), any customer name or result (there are none yet).
