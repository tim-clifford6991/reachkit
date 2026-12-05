# R14: Price anchors for the stack

**Audience:** the owner, for the call, the offer sheet and replies. **Message:** €537 of work every
month, for €49. **Call to action:** none; this is a reference.

The rule (owner ruling 1, 2026-12-04, #3656; replaces this file's old "never add them up" rule):
**each item carries what it costs elsewhere, at the low end of its source, and the monthly items add
up to one total.** Pages are counted at one a week, never at the plan's seven. These are the
figures `/pricing` and the report close print today; they are computed from `OFFER_VALUES`
(`src/lib/config/constants/offer.ts:26-36`) in `src/app/(public)/scan/[domain]/_modules/offer-stack.tsx:13-40`,
so no copy key types one. Say them exactly as the card does.

€79, the price new customers pay from 16 Jan 2027, is not an anchor. The saving is said only
against it: €30 a month, €360 a year, never "was", never struck through, never a percentage.

## Owner to do

- [ ] Re-open each source monthly, and before a large send. If a source moves, the constant in
      `OFFER_VALUES` changes first (an engineer's pull request), then this file. Never say a figure
      the card does not print that day.

## The figures (live on `/pricing`, read 2026-12-05)

Dollar figures are shown in euros at 1.1206 dollars to the euro (`USD_PER_EUR`, ECB rate of
2026-10-09), rounded to the euro.

| # | Stack item (card title) | Cost elsewhere | Source (the card's footnote) | How it is counted |
|---|---|---|---|---|
| 1 | Pages Written and Published for You | **€508 a month** | "Ahrefs survey of 879 marketers, 2025: an AI-written post costs $131 on average. That's €117 a page, counted at one page a week." https://ahrefs.com/blog/ai-content-is-5x-cheaper-than-human-content/ | $131 → €117 a page × 4.345 weeks = €508. One page a week, never × 7 |
| 2 | Google and AI Answers, Watched Weekly | **€29 a month** | "Otterly.AI's Lite plan for AI answer tracking, before tax, read 4 Dec 2026." https://otterly.ai/pricing | The cheapest plan of that vendor, as listed |
| 3 | Your Whole Site Checked | **€90, once** | "A site audit commonly costs $101 to $750; we use the low end. WebFX survey of 250 US businesses." https://www.webfx.com/seo/pricing/how-much-does-seo-audit-cost/ | $101 → €90. Once, so not in the monthly total |
| 4 | The Founder's Extras (first 20) | **€67, once** | "One founder hour at $75, the low end of the most common fee. Ahrefs survey of 439 providers, 2024." | $75 → €67. One value for the four extras; no source prices a video or a check-in alone. Once, so not in the total |
| — | **Total** | **€537 of work every month, for €49** | `offer.stack.total` (`src/lib/presentation/copy/keys/offer.ts:123`) | Items 1 + 2 only: €508 + €29 |

Not valued, because no source prices them alone: the Monday email, the 24 hours to stop any page,
the download of every page, the setup time. They sit under "Also Included" with no figure.

## How to say it (the stack, then the price)

> "Here's what you get every month. Pages written and published for you: an AI-written post costs
> about €117 elsewhere, so at one a week that's €508 a month. Google and AI answers watched every
> Monday, with up to 5 competitors: a tracker alone is €29 a month. That's €537 of work every month,
> for €49. Your whole site checked is on top, and an audit like that starts at about €90. Start by
> 15 Jan and you lock in €49 for as long as you stay: €360 a year below the €79 new customers pay
> from 16 Jan."

Name the sources when asked; the card prints them under the price. Never say ReachKit equals or
replaces a writer, an agency or a tracker: it does that work, for €49.

## Retired lines

| Line | Why |
|---|---|
| "Never add them up into a total value" (this file and `offer.md`, 2026-11-15 to 2026-12-04) | Reversed by owner ruling 1 on #3656: one total, low end of each source |
| A1 "213 freelance writers … $250–399" (Peak Freelance) | Replaced by the Ahrefs AI-written post figure the card prints |
| A2 "$611 for human-written posts" (Ahrefs) | Not the figure the card prints; an AI-written post is the like-for-like price |
| A3 "€29 to €489 a month" | The card uses the low end only: €29 |
| A4 Peec AI "$95 to $495" | Not on the card; dropped |
| A5 "43% paid $101–750" | Replaced by the card's low end, €90 once |
