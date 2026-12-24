# R15: The Get Found Launch post and the founder note

**Audience:** owners of small businesses with a website (local services, shops, hospitality,
professional services, software, creators) in the owner's own network on LinkedIn and X, and the
people the owner messages one to one. **Single message:** "Get found on Google and AI: €537 of
work every month, for €49, if you start by 31 Dec." **Call to action, every piece:** run the free
scan on your own site. One link, no second ask.

**Tone** (owner, 2026-12-03): dramatic, extreme, not serious. The drama is in the framing; every
fact, figure and date is exactly what `/pricing` prints. Nothing invented: no customer, no result,
no count.

The price is the reason to act this week; the scan is the one thing asked. The reader sees the
offer card the moment their report is done.

## Owner to do

- [ ] **Decide when to post** (README D13). Recommended: Tuesday 8 Dec 2026, about 08:30 Berlin
      time, LinkedIn first, then X the same morning.
- [ ] Edit each piece into your own voice. They are drafts. Keep the figures, the date, the time
      zone and the words "new customers" exactly as they are.
- [ ] On the morning you post, open `/pricing`. If it shows "{left} of 20 founder places left",
      you may swap "The first 20 customers" for that line, as shown. If it shows "All 20 founder
      places are taken", delete the founder line.
- [ ] Take the screenshot for the visual (below) that morning.
- [ ] You post and send. Nothing here is posted or sent by an agent.
- [ ] Reply to comments with the table in `social-posts.md` › *Replies*.
- [ ] Do not post or send any piece after 23:59 UTC on 31 Dec 2026. From 1 Jan it is false.

## The visual (both posts)

A screenshot of the offer card on `https://reachkit.app/pricing` at phone width (about 390 px),
cropped to three things: the **Get Found Launch** badge with "Get Found on Google and AI", the line
**"€537 of work every month, for €49."**, and **"Save €360 Every Year You Stay"** over "€49 a
month · Yours for as long as you stay. New customers pay €79 from 1 Jan 2027." Nothing drawn on it:
no arrow, no strike, no circle on €79.

Route: `/pricing`, the one offer component (`src/app/(public)/scan/[domain]/_modules/pricing.tsx`
with `offer-stack.tsx`, drawn on `/pricing` and the report close).

---

## LinkedIn: the launch post

> Right now, somebody is asking ChatGPT who to hire for exactly what you do.
>
> It's answering. With a name. Is it yours?
>
> I built ReachKit so it can be. Every week it writes pages that answer what your buyers ask Google
> and AI, from facts on your own site, and publishes them there. Up to 7 a week, new or updated.
> Your part: one line in your domain settings. You never write a word.
>
> It's launch week, so I've done something slightly unhinged:
> → €537 of work every month, for €49.
> → Start by 23:59 UTC on Thursday 31 Dec 2026 and that €49 is locked for as long as you stay. New
>   customers pay €79 from 1 Jan.
> → The first 20 customers also get me: a setup call, a video of their report, two check-ins and
>   my direct email. I do each one myself, so it stops at 20.
> → 30-Day Worth-It Guarantee. Not worth it in 30 days? Reply to any email for your money back.
>
> The date won't move. Not even if you ask nicely.
>
> Start with the free scan. Under a minute, no account, and it shows who Google and AI send your
> buyers to instead of you:
> https://reachkit.app/?ref=linkedin

## X: the launch post (250 characters, the link counted as 23)

> Someone is asking ChatGPT who to hire for what you do. It's mentioning somebody.
>
> ReachKit writes pages so it can be you. €537 of work every month, for €49 if you start by
> 31 Dec. New customers pay €79.
>
> Free scan, under a minute: https://reachkit.app/?ref=x

## The last-week post (Monday 28 Dec 2026 only; optional)

On Mon 28 Dec the site itself says "4 days left: €49 a month while you stay. €79 for new customers
after." (`offer.launch.days`, `offer.ts:63`). Post once, that day only: the "4" is true only then. Same
visual, taken that morning (the card then shows "4 Days Left to Save €360").

**LinkedIn**

> 4 days.
>
> That's how long €49 a month has left. At 23:59 UTC on Thursday 31 Dec it's gone. From Friday,
> new customers pay €79. The people who started by Thursday? Still €49, for as long as they stay.
>
> Start by Thursday: up to 7 pages a week written and put live on your site, ChatGPT and Google
> checked every Monday, your whole site checked. €537 of work every month, for €49, locked for as
> long as you stay. 30-Day Worth-It Guarantee.
>
> Run the free scan first. Under a minute:
> https://reachkit.app/?ref=linkedin

**X** (176 characters, the link counted as 23)

> 4 days left to lock in €49 a month for ReachKit. Thursday 23:59 UTC it ends. New customers pay €79.
>
> €537 of work every month, for €49. Free scan first: https://reachkit.app/?ref=x

---

## The founder note (one to one)

**Use:** WhatsApp, a LinkedIn message or your own email, to people you know who own a business
website. Before the launch post or the same day. One per person, written to them, never pasted
to a group. Anyone who says no goes in `opted_out_on` in the private tracker and is never written
to again.

> Hi {name}! I've launched ReachKit. Every week it writes pages that answer what buyers ask Google
> and ChatGPT, and publishes them on your own site.
>
> Would you run the free scan on {domain}? Under a minute, and it shows who Google and AI send your
> buyers to: https://reachkit.app/?ref={channel}
>
> If you like it: start by 31 Dec and it's €49 a month for as long as you stay (new customers pay
> €79). The first 20 get me on a setup call, and I'd love you to be one of them.

**Shorter (WhatsApp):**

> Hey {name}! I just launched ReachKit. Free scan shows who Google and its AI send your buyers to.
> Run it on {domain}? https://reachkit.app/?ref=whatsapp. €49 a month, locked, if you start by
> 31 Dec.

`{channel}` is the tag from README › *Channel links*: `whatsapp`, `linkedin` or `email`. After they
run the scan, the next message is `scripts.md` §3, with the walkthrough video.

---

## Evidence (live on production, `main` `2f5e01a63`, `/pricing` read 2026-12-05)

| Claim | Source (`src/lib/presentation/copy/keys/offer.ts` unless named) |
|---|---|
| Get Found Launch; Get Found on Google and AI | `offer.name` (`:61`); `offer.card.found.title` (`:95`) |
| Your part: one line in your domain settings | `landing.hero.offer.part` (`:118`); `pricing.plan.cancel` (`chrome.ts:72`) |
| Up to 7 a week, written and put live on your site; ChatGPT and Google checked every Monday | `offer.stack.pages.line`, `.watch.line` (`:98-100`); SPEC §1 *The pace* |
| From facts on your own site; you never write a word | `offer.found.line` (`:38`); `how.part.body` (`chrome.ts:290`) |
| €537 of work every month, for €49 | `offer.stack.total` (`:104`); `price-anchors.md` |
| €49 locked for as long as you stay; start by 23:59 UTC on 31 Dec 2026; €79 for new customers from 1 Jan | `offer.launch.line` (`:62`); `offer.card.now.desc` (`:71`); `offer.setup.lock` (`:86`); `offer.card.until` (`:73`); `LAUNCH_ENDS_AT`, `LIST_PRICE_EUR_CENTS` (`src/lib/config/constants/offer.ts:4-6`); Terms §4 |
| The first 20: setup call, report video, check-ins, direct line; stops at 20 | `offer.extras.line` (`:115`); `pricing.faq.places.a` (`:123`); `OFFER_PLACES` |
| 30-Day Worth-It Guarantee | `offer.guarantee.title`, `.line` (`:74-75`); Terms §4 |
| The date won't move | `LAUNCH_ENDS_AT` ("Never moved", `src/lib/config/constants/offer.ts:3-4`) |
| 4 days left on Mon 28 Dec | `offer.launch.days` (`:63`); `launchState` rounds up whole days to `LAUNCH_ENDS_AT` (`src/lib/account/offer/launch.ts`) |
| Who Google and AI send your buyers to | `report.buyers.title` (`report.ts`) |
| Under a minute, no account | `landing.hero.assurance` (`report.ts:524`) |

Never in these pieces: a ranking or a result in a number of days, "was", a percentage, €79 struck
through or without "new customers", a guessed count of places, a customer name or quote (there are
none yet).

## What to measure

- Scans and payments tagged `linkedin`, `x`, `whatsapp` and `email` in the week after the post: the
  two queries in `docs/RUNBOOK.md` §8. The deciding number is scans from the post.
- `scan_started` and `paid` in PostHog for the same days, as the totals the tags sit inside.
- If the launch post brings no scan in 3 days, put the time into founder notes instead.
