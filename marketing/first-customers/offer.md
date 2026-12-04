# The offer: Get Found Launch

The offer live on reachkit.app since 2026-12-04 13:44 UTC (#3645, merged as `b892fa3d8`). Hormozi's
aim: an offer so good people feel stupid saying no. Every line must be true on production on the
day it is said. The product items exist today; the launch extras are the founder's time.

**Source of every figure and date:** `src/lib/config/constants/offer.ts` (`LAUNCH_ENDS_AT`,
`LIST_PRICE_EUR_CENTS`, `GUARANTEE_DAYS`, `OFFER_CHECKIN_DAYS`, `OFFER_VIDEO_DAYS`),
`PRICE_EUR_CENTS` in `src/lib/config/constants/costs.ts:418`, and the strings in
`src/lib/presentation/copy/keys/offer.ts:84-124`. If any of these change, this file changes.

## The offer in one screen

| Part | What it is | Live evidence |
|---|---|---|
| Name | **Get Found Launch** | `offer.name` (`offer.ts:84`); the badge on `/pricing` |
| Launch price | **€49 a month** for a subscription started by **23:59 UTC on Friday 15 Jan 2027**, kept for as long as that subscription runs | `offer.launch.line` (`offer.ts:86`); `offer.card.now.*` (`offer.ts:95-96`); Terms §4 *Launch price lock* |
| List price | New customers pay **€79 a month from 16 Jan 2027** | `offer.card.later.line` (`offer.ts:98`); `LIST_PRICE_EUR_CENTS` 7900; live Stripe Price, both checked at build (SPEC §3 *Two live Prices, one sold*) |
| The date | Fixed. It does not move, earlier or later | `offer.card.until` (`offer.ts:100`): "This date won't move." |
| Money back, every buyer | **30-Day Money Back** on the first payment, once per business, refunded by hand | `offer.guarantee.*` (`offer.ts:105-106`); SPEC §1 *30-day money back*; Terms §4 |
| Setup, every buyer | "Set up in about 10 minutes, or we do it with you on a call" | `offer.promise.call` (`offer.ts:109`); `setup.step.time` (`setup.ts:322`) |
| Launch extras (end on the same date) | A video of your report from the founder within a day; check-ins after two weeks and after a month; the founder's direct email | `offer.card.video`, `.checkins`, `.email` (`offer.ts:102-104`); `founderDates` (`constants/offer.ts:16`) |
| Reason why | "We're launching. Our first customers shape ReachKit, so they keep this price and get the founder's time." | `offer.card.why` (`offer.ts:99`) |
| Scarcity | **None.** No count, no cap, no spots | owner rulings 1 and 5 on #3645 |

Cancelling and restarting after 15 Jan pays the price current then (Terms §4). The setup call is
for every buyer, so it is never listed as a launch extra (coordinator, 2026-12-04, #3645).

## Words: always, and never

| Always | Never |
|---|---|
| "launch price", "launch customer" | "spots", "places", "{n} left", "first 50", any count of buyers |
| "€79 a month for **new customers** from 16 Jan 2027" | €79 alone, €79 struck through, "was €79", "regular price" |
| "keep €49 a month for as long as you stay" | "% off", "save €30", "€360 a year", any saving figure |
| "Start by 23:59 UTC on 15 Jan 2027" (the time in UTC on any full statement) | "today only", "ends tonight", a timer, a deadline per reader |
| "Not worth it to you in your first 30 days? Reply to any of our emails and we refund your first payment in full." | "guaranteed results", "risk-free" stretched to mean results |
| "Set up in about 10 minutes, or we do it with you on a call" | "guaranteed setup", a setup time in hours |
| "up to 7 pages a week, new or updated" | "a page a day", "ranked in N days", "live in N days", any ranking promise |

A short line can say "Launch price until 15 Jan". A full statement (the offer sheet, the launch
post, a mail) says the time and the zone: 23:59 UTC.

## Naming convention (owner ruling 5, 2026-12-04, #3645)

Every offer name from now on follows these rules. Get Found Launch is the first.

| Rule | Get Found Launch |
|---|---|
| **Short form:** at most 30 characters, Title Case, made of a reason-why word + "Get Found" + a bundle word | "Get Found Launch" (16 characters): "Launch" is both the reason (we are launching) and the bundle (the launch extras). When the reason word and the bundle word are the same word, it is said once |
| **Long form**, for the pricing card, the offer sheet and mails: the short name, then the price, then the date | "Get Found Launch: €49 a month, start by 23:59 UTC on 15 Jan 2027" |
| **Audience words only in outreach and ads**, never in the name | "Get Found Launch for physios in Leeds" may head an ad or a message. The name itself stays "Get Found Launch" |
| **No result time in a name** | Never "30-Day Kickstart" or "Found in 14 Days" |
| **A name ends when its reason ends**, on the same date, and is never extended or reused | Get Found Launch ends at 23:59 UTC on 15 Jan 2027. The name is not used again |
| **Rename** after about 90 days, or when scan-to-paid conversion stays below the name's first four weeks for two weeks running | Not reached: Get Found Launch ends after 6 weeks |

How to measure the rename trigger at 0¢: scans and payments per week from the two queries in
`docs/RUNBOOK.md` §8. Scan-to-paid is payments ÷ scans for the same week. Write the first four
weeks' figure in the README Progress table when the name starts, and compare each week after.

The plain words beside a name stay "launch price" and "launch customer": a reader who sees only
"Get Found Launch" may not know it is a price (UX review delta, condition 20, #3645).

## The value equation

**Value = (Dream outcome × Perceived likelihood) ÷ (Time delay × Effort and sacrifice)**

| Lever | Their worry | What the offer does |
|---|---|---|
| Dream outcome ↑ | "Buyers ask ChatGPT and hear my competitor's name" | The goal in the name: get found. New pages on your own site every week. A goal, never a promise (Terms §7) |
| Likelihood ↑ | "SEO tools never did anything for me" | The free report and free first page before paying; the **30-Day Money Back**; the Monday email |
| Time delay ↓ | "SEO takes six months" | Each page goes live on its day, by itself, once the site is connected. No "live in N days" promise until a fresh site has measured it (#2916) |
| Effort ↓ | "No time, not technical" | Set up in about 10 minutes, or with us on a call. They never write a word |

The money back moves the weakest lever. A stranger has never seen a paying customer, and there are
none yet to show.

## Problems → solutions (trim and stack)

| Obstacle | Solution | Delivered by | For |
|---|---|---|---|
| "I don't know if AI mentions me" | Free scan and report: who AI and Google recommend instead of you | Product | Everyone, free |
| "No time to write" | Up to 7 pages a week, new or updated, written and published for you, in your language | Product | Every buyer |
| "Setup sounds technical" | Set up in about 10 minutes, or we do it with you on a call (WordPress-run sites are not set up for now, D8) | Product + owner | Every buyer |
| "Will it move anything?" | The Monday email: what went live and how your pages are doing | Product | Every buyer |
| "What if it's not worth it?" | 30-Day Money Back on the first payment | Owner, by hand | Every buyer |
| "My site has problems I can't see" | Your site's problems, with the fix for each | Product | Every buyer |
| "What are my competitors doing?" | Up to 5 competitors watched every week | Product | Every buyer |
| "The price will go up" | Keep €49 a month for as long as you stay | Stripe Price, Terms §4 | Launch customers |
| "I need it explained" | A video of your report from the founder, within a day of starting | Owner (`walkthrough-video.md`) | Launch customers |
| "I'll drift away" | Check-ins after two weeks and after a month | Owner (`check-ins.md`) | Launch customers |
| "Nobody to ask" | The founder's direct email | Owner | Launch customers |

Trimmed (cost more than they add now): custom pages on request, more than one site, done-for-you
site fixes, calls beyond setup, the second-month credit (old D3, cut on #3645).

## The stack, in the order it is said (one to one)

| What you get | What it would cost elsewhere (re-check before saying it) |
|---|---|
| Up to 7 pages a week, new or updated, written by AI and published on your own site | In one survey of 213 freelance writers (data from about 2021), the most common rate for a 1,500-word post was $250–399 (`price-anchors.md` A1) |
| A weekly check of your market in Google and AI answers, with up to 5 competitors | One AI-answer tracker charges €29 to €489 a month before tax, and writes nothing (A3; one to one only) |
| Your site's problems and the fix for each (an automated check) | In an SEO agency's survey of 250 US businesses, 43% paid $101–750 for an audit (A5) |
| Set up in about 10 minutes, or with us on a call | — |
| 30-Day Money Back on the first payment | — |
| Launch extras: a video of your report, two check-ins, the founder's email | — |
| **€49 a month if you start by 23:59 UTC on 15 Jan 2027, kept for as long as you stay. New customers pay €79 a month from 16 Jan 2027. Cancel any time** | |

Say the stack before the price, so €49 is compared with the stack and not with zero. Never sum the
anchors into a "total value": the items are not like for like, and a sum would be a number we
invented. Never say ReachKit equals or replaces them. Name no competing product in public. €79 is
not an anchor: it is the price a new customer will really pay, said once, with "new customers".

## Urgency and the money back (all true)

- **Urgency:** one fixed date, 23:59 UTC on Friday 15 Jan 2027. It ends the €49 lock and the launch
  extras together. In the last 7 days (from 23:59 UTC on 8 Jan) the site itself says "Launch price
  ends in {days} days" (`offer.launch.days`, `offer.ts:87`). Say the same count in a message only if
  it matches that day.
- **No scarcity.** The founder's time is a real limit, but not one that binds at the numbers we
  expect, so no count or cap is shown or said anywhere (Hormozi pass §3, #3645).
- **The money back** is for every buyer, not a launch extra, and it does not end on 15 Jan. It may be
  said in public, in its own words. In the product it is stated on the offer card, the landing
  price band, the pricing FAQ and Terms §4, and never in a product mail (SPEC §1 *30-day money
  back*). The owner refunds by hand in Stripe (`docs/walk/refund.md`), and access ends.
- **Before you pay:** "Read your report and first page before you pay" (`offer.before.read`).
- **After 15 Jan:** the offer line disappears, the site shows €79, and the money back and the free
  report stay. Nothing says "ended". Material written for the launch stops on 15 Jan.

## Partner offer: web designers and small agencies (lead getters)

> **Deferred to Phase 2 or later (D6, owner 2026-11-15).** No partner or affiliate channel now:
> simple direct sales and first revenue first. Kept here for Phase 2; not used now.

Their dream outcome: "My clients get results and I look good."

- Each client buys their own plan (no multi-site or seats, SPEC §11).
- The owner does setup for every client they bring.
- A walkthrough of the client's report the partner can show as their own advice.
- Any commission or credit waits for commercialization (D6): one plan, no add-ons.
