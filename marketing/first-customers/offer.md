# The offer: Get Found Launch

The offer live on reachkit.app (#3645 on 2026-12-04, completed by #3656's build, cut to the lean
offer by #3695 (PR #3700); production is `main` at `0ec1368fc`, `/pricing` read 2026-12-05). Hormozi's aim: an offer so good people feel
stupid saying no. Every line must be true on production on the day it is said. The product items
exist today; the founder's extras are the founder's own time, for the first 20 customers.

**Source of every figure and date:** `src/lib/config/constants/offer.ts` (`LAUNCH_ENDS_AT`,
`LIST_PRICE_EUR_CENTS`, `GUARANTEE_DAYS`, `OFFER_PLACES`, `OFFER_CALL_MINUTES`, `OFFER_CHECKIN_DAYS`,
`OFFER_VIDEO_DAYS`, `OFFER_VALUES`), `PRICE_EUR_CENTS` (`src/lib/config/constants/costs.ts:421`),
the value slots in `src/app/(public)/scan/[domain]/_modules/offer-stack.tsx`, and the strings
in `src/lib/presentation/copy/keys/offer.ts:61-125`. If any of these change, this file changes.

## The offer in one screen

| Part | What it is | Live evidence |
|---|---|---|
| Name | **Get Found Launch** | `offer.name` (`offer.ts:61`); the badge on `/pricing` |
| Outcome | **Get Found on Google and AI.** "We write the pages and put them live on your site, up to 7 a week." | `offer.card.found.title` (`offer.ts:95`); `landing.subline` (`report.ts:500`) |
| Value stack | **€537 of work every month, for €49.** Up to 7 pages a week €508 a month, ChatGPT and Google checked every Monday €29 a month; plus your whole site checked (€90, once). The sources sit in the card's closed fold-out "How we value the work" | `offer.stack.*` (`offer.ts:96-110`); `VALUE_SLOTS` (`offer-stack.tsx`); `price-anchors.md` |
| Launch price | **€49 a month** for a subscription started by **23:59 UTC on Friday 15 Jan 2027**, "Yours for as long as you stay." | `offer.launch.line` (`offer.ts:62`); `offer.card.now.desc` (`offer.ts:71`); `offer.setup.lock` (`offer.ts:86`); Terms §4 *Launch price lock* |
| New customers | Pay **€79 a month from 16 Jan 2027** | `offer.card.now.desc`, `offer.card.later.line` (`offer.ts:71-72`); `LIST_PRICE_EUR_CENTS` 7900 |
| The saving | Said once, on the card: "Save €360 Every Year You Stay" | `offer.card.save.title` (`offer.ts:111`); owner ruling 3, 2026-12-05 (#3695) |
| The date | Fixed. It does not move, earlier or later | `offer.card.until` (`offer.ts:73`): "Start by 23:59 UTC on 15 Jan 2027."; `LAUNCH_ENDS_AT` ("Never moved") |
| Founder's extras | **The Founder's Extras, for the first 20.** "A setup call, your report explained on video, check-ins and a direct line." €67, once. The detail is in the pricing FAQ. A place is never reopened | `offer.extras.line`, `.value` (`offer.ts:114-115`); `pricing.faq.places.a` (`offer.ts:123`); `OFFER_PLACES` (`constants/offer.ts:10`) |
| Guarantee, every buyer | **30-Day Worth-It Guarantee.** "Not worth it in 30 days? Reply to any email for your money back." | `offer.guarantee.*` (`offer.ts:74-75`); `pricing.faq.refund.a` (`offer.ts:77`); SPEC §1 *30-day money back*; Terms §4 |
| Setup, every buyer | "Your part: one line in your domain settings" (hero); "Cancel any time. Setup is one line in your domain settings." (under Start) | `landing.hero.offer.part` (`offer.ts:118`); `pricing.plan.cancel` (`chrome.ts:72`); `setup.step.time` (`setup.ts:322`): "Two quick checks, then one line to paste." |
| Call to action | **Start Now for €49 a Month** | `offer.start.priced` (`offer.ts:40`) |

Everyone who starts by 15 Jan keeps €49 a month, the full plan and the guarantee, whether or not
they hold one of the 20 places (`pricing.faq.places.a`, `offer.setup.late`). Cancelling and
restarting after 15 Jan pays the price current then (Terms §4).

## Words: always, and never

| Always | Never |
|---|---|
| "Get Found Launch", "launch price", "launch customer" | "spots", "first 50", any count of buyers not read from production that day |
| "the founder's extras, for the first 20 customers" ; "{left} of 20 left" only as `/pricing` shows it that day | a guessed count, a place "freed up", "more places added" |
| "€79 a month for **new customers** from 16 Jan 2027" | €79 alone, €79 struck through, "was €79", "regular price", "normally" |
| "€49 a month while you stay"; "€79 for new customers after"; "Save €360 Every Year You Stay" only where the card is shown | "% off", any percentage, a saving not tied to the €79 new customers pay from 16 Jan, the saving in a banner, headline or subject line |
| "€537 of work every month, for €49" (the sources in "How we value the work", one tap away) | any other total, "worth €567", "over €550", "replaces an agency", an exchange rate |
| "Start by 23:59 UTC on 15 Jan 2027" (the time in UTC on any full statement) | "today only", a timer, a deadline per reader |
| "30-Day Worth-It Guarantee": "Not worth it in 30 days? Reply to any email for your money back." | "guaranteed results", "risk-free" stretched to mean results |
| "Your part: one line in your domain settings"; "Setup is one line in your domain settings." | any setup time in minutes or hours, "answer a few questions", "nothing to set up", "or we do it with you on a call" to every buyer (the call is a founder's extra) |
| "up to 7 pages a week, new or updated" | "a page a day", "ranked in N days", "live in N days", any ranking promise |
| "Start Now for €49 a Month" | "Start ReachKit €49" (retired), "Buy now", "Subscribe" |

A short line can say "Lock in €49, not €79, by 15 Jan" (`offer.bar.before`, the phone bar). A full statement (the
offer sheet, the launch post, a mail) says the time and the zone: 23:59 UTC.

## Naming convention (owner, 2026-12-04, #3645 ruling 5)

Every offer name from now on follows these rules. Get Found Launch is the first.

| Rule | Get Found Launch |
|---|---|
| **Formula:** a reason-why word + "Get Found" + a bundle word. Title Case, at most 30 characters | "Get Found Launch" (16 characters). "Launch" is both the reason (we are launching) and the bundle (the launch price plus the founder's extras). When the reason word and the bundle word are the same word, it is said once. A future example: "New Year Get Found Bundle" (reason: new year; bundle word: bundle) |
| **Long form**, for the pricing card, the offer sheet and mails: the short name, then the price, then the date | "Get Found Launch: €49 a month, start by 23:59 UTC on 15 Jan 2027" |
| **Audience words only in ads** (and the one-to-one message that answers an ad), never in the name | "Get Found Launch for physios in Leeds" may head an ad. The name on `/pricing`, the sheet and every post stays "Get Found Launch" |
| **No result time in a name** | Never "30-Day Kickstart", "Found in 14 Days" or "Page One in a Week" |
| **A name ends when its reason ends**, on the same date, and is never extended or reused | Get Found Launch ends at 23:59 UTC on 15 Jan 2027. The name is not used again |
| **Rename** after about 90 days, or sooner when weekly scan-to-paid conversion sags below the name's first four weeks for two weeks running | Not reached: Get Found Launch ends after 6 weeks. If it sags in weeks 5 and 6, the date still holds; the next name starts on 16 Jan |

How to measure the rename trigger at 0¢: scans and payments per week from the two queries in
`docs/RUNBOOK.md` §8. Scan-to-paid is payments ÷ scans for the same week. Write the first four
weeks' figure in the README Progress table when the name starts, and compare each week after.

The plain words beside a name stay "launch price" and "launch customer": a reader who sees only
"Get Found Launch" may not know it is a price (UX review delta, condition 20, #3645).

## The value equation

**Value = (Dream outcome × Perceived likelihood) ÷ (Time delay × Effort and sacrifice)**

| Lever | Their worry | What the offer does |
|---|---|---|
| Dream outcome ↑ | "Buyers ask ChatGPT and hear my competitor's name" | The goal in the name and the headline: "Get Found and Mentioned by ChatGPT", Claude, Grok, Perplexity, Gemini and Google in turn. New pages on your own site every week |
| Likelihood ↑ | "SEO tools never did anything for me" | The free report and free first page before paying; the **30-Day Worth-It Guarantee**; the Monday email |
| Time delay ↓ | "SEO takes six months" | "Your pages go live in week 1." (`landing.faq.results.a`, `report.ts:584`) |
| Effort ↓ | "No time, not technical" | "Your part: one line in your domain settings." The first 20 get the founder on a 15-minute setup call |

## Problems → solutions (trim and stack)

| Obstacle | Solution | Delivered by | For |
|---|---|---|---|
| "I don't know if AI mentions me" | Free scan and report: who AI and Google recommend instead of you | Product | Everyone, free |
| "I have no time to write" | Up to 7 pages a week, written and put live on your site | Product | Every buyer |
| "Which competitors does AI mention?" | ChatGPT and Google checked every Monday, for you and up to 5 competitors | Product | Every buyer |
| "Is something broken I can't see?" | Your whole site checked, with a fix for each problem | Product | Every buyer |
| "Will it move anything?" | The Monday email: what went live and what's next | Product | Every buyer |
| "What if it's not worth it?" | 30-Day Worth-It Guarantee, and a download of every page | Owner, by hand | Every buyer |
| "The price will go up" | €49 a month, yours for as long as you stay | Stripe Price, Terms §4 | Everyone who starts by 15 Jan |
| "I'm not technical" | A setup call, 15 minutes | Owner (`setup-call.md`) | First 20 |
| "I don't understand my report" | Your report explained on video, within a day | Owner (`walkthrough-video.md`) | First 20 |
| "I'll lose track" | Check-ins after two weeks and after a month | Owner (`check-ins.md`) | First 20 |
| "Nobody to ask" | A direct line: email the founder any time | Owner | First 20 |

The question lines ("No time to write?" and the rest) left the card on #3695; the obstacles stay
here as the owner's checklist, not as card copy.

Every buyer outside the 20 who gets stuck at setup reads "Stuck? Email us at hello@reachkit.app and
we'll help you finish." (`offer.setup.help.all`, `offer.ts:99`), and the owner answers that mail.

Trimmed (cost more than they add now): custom pages on request, more than one site, done-for-you
site fixes, the second-month credit (old D3, cut on #3645).

## The stack, in the order it is said (one to one and on `/pricing`)

| What you get | Cost elsewhere (`price-anchors.md`) |
|---|---|
| Up to 7 pages a week, written and put live on your site | €508 a month |
| ChatGPT and Google checked every Monday, for you and up to 5 competitors | €29 a month |
| Your whole site checked, with a fix for each problem | €90, once |
| A Monday email: what went live and what's next | — |
| Edit or stop any page before it goes live | — |
| **€537 of work every month, for €49.** | |
| The Founder's Extras, for the first 20. A setup call, your report explained on video, check-ins and a direct line. | €67, once |
| **Save €360 Every Year You Stay. €49 a month, yours for as long as you stay. New customers pay €79 from 16 Jan 2027. Start by 23:59 UTC on 15 Jan 2027. 30-Day Worth-It Guarantee. Cancel any time.** | |

Say the stack before the price, so €49 is compared with €537 and not with zero. The total adds the
two monthly items only (€508 + €29); the one-off check and the extras stay out of it, and the €30
price difference is never added as "work" (#3656 `Selling copy, final` §12). Each figure says its
source when asked, in the words of the card's fold-out "How we value the work" (`price-anchors.md`); never an exchange rate. Never say ReachKit equals or replaces an
agency or a tool.

## Urgency and scarcity (all true)

- **Urgency:** one fixed date, 23:59 UTC on Friday 15 Jan 2027. It ends the €49 lock and the
  founder's extras together. In the last 14 days the banner counts down ("{days} days left: €49 a
  month while you stay. €79 for new customers after.", `offer.launch.days`, `offer.ts:63`), and in
  the last 24 hours the card says "Final Hours to Save €360" (`offer.card.save.last.title`). Say a day count in a message only if it matches the
  site that day.
- **Scarcity:** the founder's extras stop at 20 customers, because the founder does each one
  himself. A place is never freed or added. Say "the first 20", or the "{left} of 20 left" the card
  shows that day (drawn from 5 taken, `offer.extras.left`, on the card only); never a guess.
  When all 20 are taken, say "Everything else here is still included." (`offer.extras.gone`).
- **The guarantee** is for every buyer and does not end on 15 Jan. It may be said in public, in its
  own words. In the product it is on the offer card, the landing price band, the pricing FAQ and
  Terms §4, and never in a product mail (SPEC §1 *30-day money back*). The owner refunds by hand in
  Stripe (`docs/walk/refund.md`), and access ends.
- **Before you pay:** "See Your Free Report First" (`pricing.close.title`, the head of `/pricing`),
  "Want proof before you pay? Scan your site free first" (`pricing.plan.unsure`, `.scan`).
- **After 15 Jan:** the banner and the extras disappear, the site shows €79 with the same stack
  ("€537 of work every month, for €79."), and the guarantee and the free report stay. Material
  written for the launch stops on 15 Jan.

## Partner offer: web designers and small agencies (lead getters)

> **Deferred to Phase 2 or later (D6, owner 2026-11-15).** No partner or affiliate channel now:
> simple direct sales and first revenue first. Kept here for Phase 2; not used now.

Their dream outcome: "My clients get results and I look good."

- Each client buys their own plan (no multi-site or seats, SPEC §11).
- A walkthrough of the client's report the partner can show as their own advice.
- Any commission or credit waits for commercialization (D6): one plan, no add-ons.
