# R15: The Get Found Launch post and the founder note

**Audience:** owners of small businesses with a website (local services, shops, hospitality,
professional services, software, creators) in the owner's own network on LinkedIn and X, and the
people the owner messages one to one. **Single message:** "We're launching: start by 15 Jan and
keep €49 a month for as long as you stay." **Call to action, every piece:** run the free scan on
your own site. One link, no second ask.

The price is the reason to act this week; the scan is the one thing asked. The reader sees the
offer card the moment their report is done.

## Owner to do

- [ ] **Decide when to post** (README D13). Recommended: Tuesday 8 Dec 2026, about 08:30 Berlin
      time, LinkedIn first, then X the same morning.
- [ ] Edit each piece into your own voice. They are drafts. Keep the date, the time zone, the two
      prices and the words "new customers" exactly as they are.
- [ ] Take one screenshot for the visual (below) on the morning you post.
- [ ] You post and send. Nothing here is posted or sent by an agent.
- [ ] Reply to comments with the table in `social-posts.md` › *Replies* (its "What does it cost?"
      and "Can I get my money back?" rows carry the launch words).
- [ ] Do not post or send any piece after 23:59 UTC on 15 Jan 2027. From 16 Jan it is false.

## The visual (both posts)

A screenshot of the offer card on `https://reachkit.app/pricing` at phone width (about 390 px):
the **Get Found Launch** badge, "Start by 15 Jan · €49 · a month, for as long as you stay" beside
"Start from 16 Jan 2027 · €79 · a month", and the line "Start by 23:59 UTC on 15 Jan 2027 for the
launch price and the founder's extras. This date won't move." Crop above the feature list.
Nothing drawn on it: no arrow, no strike, no circle on €79.

Route: `/pricing`, the one offer component (`src/app/(public)/scan/[domain]/_modules/pricing.tsx`,
drawn on `/pricing` and the report close).

---

## LinkedIn: the launch post

> ReachKit has a launch price, and it ends on a fixed date.
>
> What it does: when your buyers ask Google or ChatGPT what to use, the businesses that get named
> are the ones with pages that answer the question. ReachKit writes those pages from facts on your
> own site and publishes them there, up to 7 a week, new or updated. You don't write a word.
>
> The launch price:
> → €49 a month if you start by 23:59 UTC on Friday 15 Jan 2027, and you keep it for as long as
>   you stay.
> → New customers pay €79 a month from 16 Jan. The date won't move.
> → Launch customers also get a video of their report from me, two check-ins and my direct email.
>
> For every customer: set up in about 10 minutes, or we do it with you on a call. And if it's not
> worth it to you in your first 30 days, reply to any of our emails and we refund your first
> payment in full.
>
> Start with the free scan. It shows who Google and AI send your buyers to today, and the
> questions no page of yours answers. Under a minute, no account:
> https://reachkit.app/?ref=linkedin

## X: the launch post (272 characters, the link counted as 23)

> ReachKit launch price: €49/month if you start by 15 Jan, kept for as long as you stay. New
> customers pay €79 from 16 Jan.
>
> It writes pages that answer what your buyers ask Google and AI, and publishes them on your own
> site.
>
> Start with a free scan: https://reachkit.app/?ref=x

## The last-week post (from Mon 11 Jan 2027; optional)

The site itself counts down from 23:59 UTC on 8 Jan ("Launch price ends in {days} days",
`offer.launch.days`, `offer.ts:87`). Post once in that week, on Monday 11 Jan, and never after 15
Jan. Same visual, taken that morning (the card then shows the count).

**LinkedIn**

> The ReachKit launch price ends at 23:59 UTC this Friday, 15 Jan.
>
> Start by then and it's €49 a month for as long as you stay, with a video of your report from me,
> two check-ins and my direct email. New customers pay €79 a month from 16 Jan. The date won't
> move.
>
> Not sure yet? Run the free scan first. It shows who Google and AI send your buyers to, in under a
> minute: https://reachkit.app/?ref=linkedin

**X** (245 characters)

> The ReachKit launch price ends at 23:59 UTC on Fri 15 Jan.
>
> Start by then: €49/month for as long as you stay.
> New customers pay €79 from 16 Jan. The date won't move.
>
> See who Google and AI send your buyers to first, free: https://reachkit.app/?ref=x

---

## The founder note (one to one)

**Use:** WhatsApp, a LinkedIn message or your own email, to people you know who own a business
website. Before the launch post or the same day. One per person, written to them, never pasted
to a group. Anyone who says no goes in `opted_out_on` in the private tracker and is never written
to again.

> Hi {name}, quick one: I've launched ReachKit. It writes pages that answer what buyers ask Google
> and ChatGPT, and publishes them on your own site every week.
>
> Would you run the free scan on {domain}? It takes under a minute and shows who Google and AI
> send your buyers to: https://reachkit.app/?ref={channel}
>
> If you like what you see: start by 15 Jan and it's €49 a month for as long as you stay (new
> customers pay €79 from 16 Jan), and I'll set it up with you.

**Shorter (WhatsApp):**

> Hey {name}! I've just launched ReachKit. Free scan shows who ChatGPT and Google send your buyers
> to. Run it on {domain}? https://reachkit.app/?ref=whatsapp. Launch price €49/month if you start
> by 15 Jan.

`{channel}` is the tag from README › *Channel links*: `whatsapp`, `linkedin` or `email`. After they
run the scan, the next message is `scripts.md` §3, with the walkthrough video.

---

## Evidence (live on production, read 2026-12-04)

| Claim | Source |
|---|---|
| Get Found Launch; €49 kept for as long as you stay; start by 23:59 UTC on 15 Jan 2027; €79 for new customers from 16 Jan 2027; the date won't move | `offer.name`, `offer.launch.line`, `offer.card.now.*`, `offer.card.later.line`, `offer.card.until` (`src/lib/presentation/copy/keys/offer.ts:84-100`); `LAUNCH_ENDS_AT`, `LIST_PRICE_EUR_CENTS` (`src/lib/config/constants/offer.ts:4-6`); `/pricing` read on production 2026-12-04 |
| Video, two check-ins, direct email | `offer.card.video`, `.checkins`, `.email` (`offer.ts:102-104`) |
| Set up in about 10 minutes, or on a call | `offer.promise.call` (`offer.ts:109`) |
| 30 days, first payment refunded in full | `offer.guarantee.line` (`offer.ts:106`); Terms §4 |
| Up to 7 a week, new or updated | `offer.cadence.page` (`offer.ts:34`); SPEC §1 *The pace* |
| From facts on your own site; you don't write a word | `offer.found.line` (`offer.ts:42`); `landing.plan.time.line` (`landing.ts:59`) |
| Who Google and AI send your buyers to; questions no page answers | `report.buyers.title` (`report.ts:762`); `report.top.offer` (`report.ts:759`) |
| Under a minute, no account | `landing.hero.assurance` (`report.ts:539`) |

Never in these pieces: a ranking or a result in a number of days, a saving figure or percentage,
"was", €79 without "new customers", a count of customers or spots, a customer name or quote (there
are none yet).

## What to measure

- Scans and payments tagged `linkedin`, `x`, `whatsapp` and `email` in the week after the post: the
  two queries in `docs/RUNBOOK.md` §8. The deciding number is scans from the post.
- `scan_started` and `paid` in PostHog for the same days, as the totals the tags sit inside.
- If the launch post brings no scan in 3 days, put the time into founder notes instead.
