# R14: Price anchors for the stack

**Audience:** the owner, for the call, the offer sheet and replies. **Message:** €537 of work every
month, for €49. **Call to action:** none; this is a reference.

The rule (owner ruling 1, 2026-12-04, #3656; replaces this file's old "never add them up" rule):
**each item carries what it costs elsewhere, at the low end of its source, and the monthly items add
up to one total.** Pages are counted at one a week, never at the plan's seven. These are the
figures `/pricing` and the report close print today; they are computed from `OFFER_VALUES`
(`src/lib/config/constants/offer.ts`) in `src/app/(public)/scan/[domain]/_modules/offer-stack.tsx`,
so no copy key types one. Say them exactly as the card does. Owner ruling 1 of 2026-12-05 (#3695)
keeps each euro value and the total, and removes the exchange-rate line, the footnotes and the
source titles from the card: the sources sit in the card's closed fold-out "How we value the work".

€79, the price new customers pay from 16 Jan 2027, is not an anchor. The saving is said once, on
the card ("Save €360 Every Year You Stay"), and never as "was", a strike or a percentage.

## Owner to do

- [ ] Re-open each source monthly, and before a large send. If a source moves, the constant in
      `OFFER_VALUES` changes first (an engineer's pull request), then this file. Never say a figure
      the card does not print that day.

## The figures (live on `/pricing`, read 2026-12-05)

Three of the four figures come from dollar sources. The code converts them (`USD_PER_EUR` in
`src/lib/config/constants/costs.ts`); no page, sheet or message states the rate. Where a source is
named, say its own figure with "about €…" beside it, as the fold-out does.

| # | Card row | Cost elsewhere | Source (the fold-out's words) | How it is counted |
|---|---|---|---|---|
| 1 | Up to 7 pages a week, written and put live on your site | **€508 a month** | "A page: $131, about €117, counted at one page a week. It is the average AI-written post in an Ahrefs survey of 879 marketers (2025)." https://ahrefs.com/blog/ai-content-is-5x-cheaper-than-human-content/ | $131 → €117 a page × 4.345 weeks = €508. One page a week, never × 7 |
| 2 | ChatGPT and Google checked every Monday, for you and up to 5 competitors | **€29 a month** | "Tracking in ChatGPT and Google: €29 a month, Otterly.AI's Lite plan." https://otterly.ai/pricing | The cheapest plan of that vendor, as listed in euros; no conversion |
| 3 | Your whole site checked, with a fix for each problem | **€90, once** | "A site check: from $101, about €90 (WebFX)." https://www.webfx.com/seo/pricing/how-much-does-seo-audit-cost/ | $101 → €90, the low end of $101 to $750. Once, so not in the monthly total |
| 4 | The Founder's Extras (first 20) | **€67, once** | "A founder hour: $75, about €67 (Ahrefs)." Shown only while places are left | $75 → €67, the low end of the most common fee (Ahrefs survey of 439 providers, 2024). One value for the four extras. Once, so not in the total |
| — | **Total** | **€537 of work every month, for €49** | `offer.stack.total` (`src/lib/presentation/copy/keys/offer.ts:104`) | Items 1 + 2 only: €508 + €29 |

Not valued, because no source prices them alone: the Monday email, the 24 hours to stop any page,
the download of every page, the setup. The Monday email and "Edit or stop any page before it goes
live" are card rows with no figure.

## How to say it (the stack, then the price)

> "Here's what you get every month. Up to 7 pages a week, written and put live on your site: an
> AI-written page costs about €117 elsewhere, so even at one a week that's €508 a month. ChatGPT
> and Google checked every Monday, for you and up to 5 competitors: a tracker alone is €29 a month.
> That's €537 of work every month, for €49. Your whole site checked is on top, and a check like that
> starts at about €90. Start by 15 Jan and it's €49 a month while you stay. New customers pay €79
> from 16 Jan."

Name the sources when asked; the card holds them in its closed fold-out "How we value the work". Never say ReachKit equals or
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
| "Dollar prices are shown in euros at 1.1206 dollars to the euro." and footnotes ¹–⁴ | Removed from the card by owner ruling 1 of 2026-12-05 (#3695); the sources sit in the fold-out |
