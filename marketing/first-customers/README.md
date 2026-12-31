# First customers: the Get Found Launch

The living plan for ReachKit's first paying customers. The `growth-marketing` agent reads this
folder first for any acquisition, offer, outreach or launch work, and updates it in the same pull
request as the work it changes. Nothing here overrides `docs/SPEC.md`, `docs/PROCESS.md`, #2513 or
the owner's rulings on #2299, #2513 and #3645; where they disagree, they win and this folder is
fixed.

| File | Holds |
|---|---|
| `README.md` | Goal, status, open owner decisions, readiness gates, change log |
| `offer.md` | The Get Found Launch offer: what it is, the words to use and never use, the naming convention, value equation, the €537 stack, urgency, the founder's extras for the first 20, the 30-Day Worth-It Guarantee, partner offer (deferred, D6) |
| `icp-and-sources.md` | Who the first customers are, how to score them, where to find them |
| `playbook.md` | Tactics: the pitch, the resources to make, the timeline to 31 Dec 2026 |
| `scripts.md` | R4: outreach scripts (EN), follow-ups and the call agenda |
| `offer-sheet.md` | R5: the one-page offer sheet, one to one, the same figures as `/pricing`, valid to 31 Dec 2026 |
| `walkthrough-video.md` | R6: the 5-minute report walkthrough template |
| `setup-call.md` | R8: the Founder Setup Call checklist (first 20 customers), checked against `/setup` |
| `social-posts.md` | R10: six LinkedIn and X posts, one finding each, and the posting calendar |
| `check-ins.md` | R12: day-14 and day-30 check-ins and the referral ask |
| `price-anchors.md` | R14: what each item costs elsewhere and the €537 monthly total, as `/pricing` prints them |
| `launch.md` | R15: the launch post (LinkedIn, X), the last-week post and the founder note |
| `lead-mail-launch-ends.md` | R16: draft copy of the lead mail "Launch price ends 31 Dec", and who would build it |
| `lead-week.md` | R17: one week of leads, ten minutes a day, no ad spend |
| `leads.csv` | The lead tracker's columns (the owner keeps the filled copy private, never in the repo). `entity_type`: `company`, `sole_trader` or `partnership`, blank until known. `opted_out_on`: the date they said no; never contact again |

Method: Alex Hormozi, *$100M Offers* (value equation, starving crowd, problems → solutions,
trim and stack, MAGIC naming, scarcity, urgency, bonuses, guarantees) and *$100M Leads*
(the Core Four, lead magnets, ACA warm outreach, the Rule of 100, lead getters). The CLOSER
sales frame is from his sales training. Applied to ReachKit by commercialization on #3645
(`Offer, Hormozi pass`).

## Goal

50 paying customers, each with a page live on their own domain, without buying attention first.
This is an internal goal: it is never said to a customer, and it is not a cap or a count. Everyone
whose subscription starts by 23:59 UTC on Thursday 31 Dec 2026 is a launch customer on €49 a month
for as long as they stay; new customers pay €79 a month from 1 Jan 2027. The first 20 of them also
get the founder's extras. The goal is reviewed on 1 Jan 2027.

## The rules this plan works inside

1. **The 30-Day Worth-It Guarantee** (owner, 2026-12-04, #3645 ruling 4, named on #3656; SPEC §1
   *30-day money back*). Every buyer may ask for their first payment back within 30 days, once per
   business; the owner refunds by hand (`docs/walk/refund.md`) and access ends. It may be said in
   public and one to one, in its own words. In the product it never sits in a mail. The setup
   line for every buyer is "Your part: one line in your domain settings", with no time in minutes
   (#3695); the setup call is a founder's extra for the first 20 only (#3656).
2. **Every free scan is a public card on `/scans`** (SPEC §2). We never scan a prospect's site for
   them. We show what AI says about their market by asking an AI by hand, and they run the scan.
3. **English first** (owner, 2026-11-15, D10). English-speaking businesses in English-speaking
   countries. No cold email for now (D11): the researched leads are reached by a LinkedIn
   connection plus a message, and by public posts. Anyone who says no is never contacted again
   (`opted_out_on` in the tracker).
4. **Customer words** (owner, 2026-12-04, #3645 and #3656). Say "Get Found Launch" as the name,
   "launch price" and "launch customer", "€537 of work every month, for €49", "start by 23:59 UTC on
   31 Dec 2026: €49 a month while you stay", "new customers pay €79 a month from 1 Jan 2027", "the
   founder's extras, for the first 20", "30-Day Worth-It Guarantee", "Your part: one line in your
   domain settings" and "Start Now for €49 a Month". The saving ("Save €360 Every Year You Stay") is
   said once, on the card, and only where the card is shown (#3695 ruling 3). No exchange rate, no
   setup time in minutes, "answer a few questions" or "nothing to set up". Never "spots", "first 50", a guessed count, "was", "%", €79 struck through or without
   "new customers", a ranking promise or a result in a number of days. The date never moves. The
   full list is `offer.md` › *Words*.
5. **Offer names** follow the naming convention in `offer.md` (owner, 2026-12-04, #3645 ruling 5).
6. **Copy sells first** (owner, 2026-12-04; `docs/PROCESS.md` rule 7). Every line a stranger
   reads makes them want to start: lead with what they get; a limit is said once, where asked. A
   line that reads as a reason not to start is a defect. growth-marketing writes these lines.
7. **No compliance or legal step** (owner, 2026-12-04, #3645 rulings 2 and 3; #3646). What keeps a
   claim true still applies: the price really rises on the date, the date is one constant, the money
   back is honoured, every figure has a source.

The pace wording is "up to 7 pages a week, new or updated" until SPEC §1 *The pace* changes (#2513).

## Aggregate figures across stored scans

A figure across many scans is allowed in a post only when it is true as stated, so every condition
below holds. None has been posted.

1. Name no site, business or person, including rivals named in AI answers.
2. Every figure covers at least 20 sites, and no slice (town, category) goes below 20.
3. State the population: "Of {N} sites scanned with ReachKit between {d1} and {d2}".
4. Exclude the owner's, test and fixture scans and removed domains.
5. Keep the query, the date and N with the post (in this folder, next to the post).
6. Never call the sample "businesses" in general.

## Readiness gates (from the growth plan, 2026-11-11)

| # | Gate | Status |
|---|---|---|
| G1 | A stranger walk on a customer's domain, subdomain connects only (D8). WordPress-run sites are not walked, pitched or set up for now | open |
| G2 | 7 of 7 pages a day for 7 days in a row (#2498) | open |
| G3 | Legal sign-offs: #1614 and the DPA lawyer review | **dropped as a gate 11-15 (D9); compliance removed as a concept and a gate 2026-12-04 (#3645, #3646)** |
| G4 | Daily spend ceiling ruled for outreach and launch days (about 80 full-cost scans a day today) | closed 11-15 by D5: ceiling unchanged, outreach staggered |
| G5 | Pace wording in SPEC §1 matches the 11-10 ruling | open |

Warm outreach may start now. Strangers are not pushed to pay (signal openers, the walkthrough offer to a stranger) until G1 and G2 are closed. The public site sells to anyone since 2026-12-04, so when the launch post goes out is D13.

## Open owner decisions

| # | Decision | Recommended | Status |
|---|---|---|---|
| D1 | Price lock: €49 a month while they stay | Yes | **replaced 2026-12-04 (#3645 rulings 1 and 3): every subscription started by 23:59 UTC on 31 Dec 2026 keeps €49 while it runs. Live in Terms §4 *Launch price lock* and said to customers** |
| D2 | The setup promise, plus "read your report and first page before you pay" | Yes | **ruled 11-15, lifted 2026-11-20 (#2981); the refund line replaced 2026-12-04 (#3645 ruling 4): a 30-day money back on the first payment, every buyer, named the 30-Day Worth-It Guarantee (#3656). The setup line is now "Your part: one line in your domain settings" (#3695, replacing "Set up in about 10 minutes, and we do the rest"); the call is a founder's extra for the first 20 (#3656)** |
| D3 | Credit: no page live in 7 days → second month free | Hold | **cut 2026-12-04 (#3645, the Hormozi pass's defaults)** |
| D4 | Scarcity and end date | Yes | **replaced 2026-12-04 (#3645): one date, never moved since the owner set it to 23:59 UTC on Thu 31 Dec 2026 on 2026-12-08 (SPEC §1 *Two prices*); €79 a month for new customers from 1 Jan 2027. Scarcity ruled the same day on #3656: the founder's extras (setup call, report video, two check-ins, direct email) for the first 20 customers, a place never freed; counted from production (`offer_spots`), shown as "{left} of 20 left" from 5 taken** |
| D5 | Raise the daily scan ceiling on outreach days (G4) | Size with commercialization | **ruled 11-15: keep 1,000¢; launch in small steps, no day planned past ~80 scans; Product Hunt waits** |
| D6 | Partner (web designer) terms | Setup help only until commercialization rules | **ruled 11-15: no partner or affiliate channel now; deferred to Phase 2 or later** |
| D7 | A "how did you hear about us" field or a fourth analytics event | Ask by hand | **ruled 11-15: tagged links per channel (`?ref=`), table below; stored since #2692** |
| D8 | WordPress sites | Skip | **ruled 11-15, widened the same day (#2698): WordPress-run sites are not pitched or set up for now, and score 0 on "can set it up"** |
| D9 | Lawyer and compliance work before revenue | — | **ruled 11-15 (#2698): none. 2026-12-04 (#3645 rulings 2 and 3, #3646): compliance removed as a concept and a gate until the owner brings it back** |
| D10 | Market | — | **ruled 11-15 (#2698): English-speaking countries and businesses first. The German push waits** |
| D11 | Cold email | — | **ruled 11-15 (#2698): none for now. The 111 researched leads are reached by LinkedIn (connection plus message) and public posts** |
| D12 | Offer naming | — | **ruled 2026-12-04 (#3645 ruling 5): a reason-why word + "Get Found" + a bundle word; audience words only in ads; no result time; a name ends when its reason ends; rename after about 90 days or a two-week sag in scan-to-paid. Written out in `offer.md` › *Naming convention*; Get Found Launch is the first name** |
| D13 | When the launch post goes out (`launch.md`), while G1, G2 and the sell milestone (#3313) are open | **Post on Tue 8 Dec 2026.** The offer is already on every public page, the date does not move, and each week of waiting spends one of the four weeks and leaves founder places to strangers. The pause rule (`playbook.md` §4) still stops outreach if a customer has no page live within a week | **open** |
| D14 | The lead mail "Launch price ends 31 Dec" (`lead-mail-launch-ends.md`): the privacy notice today allows only the three nurture follow-ups and the win-back mail | **Yes: add this one mail to the privacy notice in the pull request that builds it (customer-success and an engineer), and send it once on Mon 28 Dec 2026 09:00 UTC** | **open** |
| D15 | Anyone already told the old offer in writing ("first 50", "spots", "31 Jan 2027") | **Check the sent messages. If any went out, send that person one line with the new date before 8 Dec.** Checkout sells €79 from 1 Jan by code, with no coupon, so a 31 Jan promise cannot be kept after 31 Dec | **open; the Progress table shows 0 contacts, so likely none** |

## Channel links (D7)

Every link we hand out carries its channel. Use exactly these tags, lower case.

| Channel | Link |
|---|---|
| LinkedIn (messages and posts) | `https://reachkit.app/?ref=linkedin` |
| X | `https://reachkit.app/?ref=x` |
| WhatsApp and SMS | `https://reachkit.app/?ref=whatsapp` |
| Email, warm (people the owner knows) | `https://reachkit.app/?ref=email` |
| Reddit | `https://reachkit.app/?ref=reddit` |
| Indie Hackers, BetaList and founder communities | `https://reachkit.app/?ref=community` |
| Events, BNI, IHK, coworking (QR code) | `https://reachkit.app/?ref=event` |
| A customer's referral | `https://reachkit.app/?ref=referral` |

The tag is stored (#2692, live on production 2026-11-15): a free scan started from `/?ref={tag}`
keeps an allow-listed tag in `scans.ref` (`src/lib/analytics/ref.ts`), and a payment counts under
the tag of the scan its site was bought from. The owner reads both counts with the two queries in
`docs/RUNBOOK.md` §8, *Where the free scans and payments came from*. A purchase from `/pricing`, or
a scan started from any other page, reads `(none)`, so still ask every payer where they heard of us
and write it in `heard_from` in the private tracker. The three analytics events (`scan_started`,
`paid`, `draft_published`) carry no channel and stay that way.

## Progress

| Date | Contacts | Replies | Scans run | Calls | Paying | Founder places taken (of 20) | Set up (self / founder call) | Refunds asked | Scan-to-paid (week) |
|---|---|---|---|---|---|---|---|---|---|
| 2026-11-15 | 0 | 0 | 0 | 0 | 0 | — | — | — | — |
| 2026-12-04 (Get Found Launch live) | — | — | — | — | 0 | 0 | — | — | — |

Scan-to-paid is the week's payments ÷ the week's scans, from the two queries in `docs/RUNBOOK.md`
§8. The name's first four weeks set the baseline for the rename rule (`offer.md` › *Naming
convention*).

## Change log

- 2026-12-05 (#3697; the lean offer as live on `main` `0ec1368fc` after #3695 / PR #3700): every
  file in `first-customers/` and `see-it-work/` quotes the lean offer. The setup line is "Your part:
  one line in your domain settings", with no minutes anywhere ("about 5 minutes" stays only where a
  file quotes the web-person mail). No exchange rate and no footnotes: `price-anchors.md` keeps each
  euro value and the €537 total (owner ruling 1 of 2026-12-05) and points to the card's fold-out
  "How we value the work". The banner is "Start by 15 Jan: €49 a month while you stay. €79 for new
  customers after."; the saving is said once, on the card. The founder's extras are one line plus
  the count. The headline is "Get Found and Mentioned by" and, in turn, ChatGPT, Claude, Grok,
  Perplexity, Gemini and Google. The offer sheet and the
  stack in `offer.md` are re-drawn from the live card. Rule 4, D2 and the playbook's setup-timing
  step are updated.

- 2026-12-05 (#3659; the offer as live on `main` `2f5e01a63` after #3656): every file matches
  `/pricing` word for word. The setup call is a founder's extra for the first 20 customers, and no
  file promises it, the video, the check-ins or the direct email to every buyer; every buyer keeps
  "Set up in about 10 minutes, and we do the rest", €49 locked, the full plan and the 30-Day
  Worth-It Guarantee (the new name of the money back). `price-anchors.md`: the "never add them up"
  rule is replaced by owner ruling 1 on #3656 (a cost-elsewhere value at the low end of each source,
  pages at one a week, one total: €537 of work every month, for €49); the old anchors A1–A5 are
  retired for the card's four sourced figures. The saving is now said, only against the €79 new
  customers pay from 16 Jan (€30 a month, €360 a year); never "was", a strike or "%". The button is
  "Start Now for €49 a Month". `offer.md` gains the full naming convention (D12). The launch posts
  are rewritten in the owner's tone (dramatic, extreme, not serious) and re-checked against PROCESS
  rule 7 *Copy sells first*, now README rule 6; the lead mail "Launch price ends 15 Jan" is
  rewritten to lead with what they keep and drops the extras (a mail never names places). Lines that
  read as a reason not to start were rewritten across `scripts.md`, `playbook.md` and
  `social-posts.md`. D2, D4 and D12 updated; the Progress table counts founder places.

- 2026-12-04 (#3645, live as `b892fa3d8`): every file moved to the Get Found Launch offer: €49 a
  month for a subscription started by 23:59 UTC on Fri 15 Jan 2027, kept while it runs; €79 a month
  for new customers from 16 Jan 2027; a 30-day money back on the first payment for every buyer;
  launch extras (report video, two check-ins, the founder's email); the setup call for every buyer;
  no count, cap or spots. Removed from every file: "first 50", "spots", `{left}`, "31 Jan 2027",
  the 30-Day Kickstart name, "Payments aren't refunded" as the refund answer, the held price-lock
  notes, "VAT included" (not printed on any live surface; the Prices are tax-inclusive) and the
  old trust-compliance citations. `offer.md` rewritten around the live offer, with the words to use
  and never use, and the naming convention (owner ruling 5, D12). D1–D4 and D9 updated; D12 ruled;
  D13–D15 opened. New: `launch.md` (R15), `lead-mail-launch-ends.md` (R16, copy only),
  `lead-week.md` (R17). The playbook timeline runs to 15 Jan 2027. The Progress table gains refunds
  and scan-to-paid. `setup-call.md`: Checkout asks only for email and card (SPEC §3), and the terms
  mail carries the lock and the money back. Rules 5 and 6 added.

- 2026-11-20 (#2994; owner rulings on #2981, D4 replaced on #2299, ruling 57 on #2722): the
  outreach material speaks of the first 50 customers, spots left and a 10-minute setup. D4 is one
  pool of 50 spots until the end of 31 Jan 2027 UTC; the batch sizes and interim dates are gone
  from every file, the playbook timeline and the scripts included, and the gate between them is
  now a pause rule. D2 is lifted: the setup promise is public, and the 48-hour promise is gone. D3
  stays held, its gate re-worded to "first page live within a week of setup". The price-lock line
  is held for Terms §4 (#2993), so no customer line promises it. The Progress table measures "Set
  up in about 10 minutes, or a call"; `leads.csv` swaps its 48-hour column for `set_up_by` and
  `first_live_on`. The plan is now "the first 50". Rule 4 (customer words) added. Overlaps #2988,
  which rewrites rule 1, D2 and D4 with the same words.

- 2026-11-15: owner rulings on #2698 recorded as D9–D11 and a wider D8. No lawyer and no compliance
  gate before revenue (G3 dropped as a gate); English first, the German push dropped from the
  Founding 50; no cold email for now, the researched leads go by LinkedIn and public posts;
  WordPress-run sites skipped for all 50. Removed: the trust-compliance channel rule, the
  cold-email conditions and footer, the Companies House and mailbox steps, gates G6 and G7, the
  cold-email channel link and the DE prerequisites. Kept: `entity_type` and `opted_out_on`, the
  true-claim fixes (anchors, urgency, refund wording, the price lock mailed after payment), and the
  seo-master and customer-success changes. The aggregate rules keep only what makes a figure true.

- 2026-11-15: the three specialist reviews on #2693 applied (#2698).
  - seo-master: the approved answer to "Will Google penalise AI pages?" (call, written, DE draft,
    *Never say*) in `scripts.md` §7, the playbook and the social replies; the byline and AI-note
    bullet held until #1127.
  - customer-success: check-ins read only the stored pages, quote the landing's results line, no
    "sticks" promise (a stopped topic rests four weeks), a fuller cancel line, the referral's
    personal setup only while a wave is open; the setup call fits 15 minutes, names the real mails
    and Checkout fields, and follows up only where the product's reminders and mails haven't. The
    baeckerei-hinkel replay became wave-3 gate G7.
  - trust-compliance: rule 3 replaced by the channel rule (F1, F2); cold email cleared with
    conditions, lawyer confirm pending (C1–C7, gate G6), unused until D9–D11; the cold footer (F3);
    `entity_type` and `opted_out_on` in `leads.csv` (also added to the owner's private copy:
    `company` only for UK rows from a Companies House listing); anchors reworded and the
    equivalence line dropped (F5); true wave urgency (F6); promise and refund wording, and the
    price lock confirmed by a mail by hand (F7); aggregate rules (F9); referrals introduced by the
    customer (F10).
  - The channel tag is now stored with the scan (#2692), so the dependency note is replaced. The
    cold email links `?ref=coldemail`, the tag on the allow-list and in the channel table.

- 2026-11-15: owner ruled D8 on #2694: WordPress sites are skipped for wave 1. G1 tests subdomain
  connects only; WordPress-run sites are not pitched or set up in wave 1 and score 0 on "can set it
  up" for wave 1 (`icp-and-sources.md`). `setup-call.md`, the playbook's G1 step and the WordPress
  objection in `playbook.md` and `scripts.md` follow.

- 2026-11-15: R10 drafted (#2694): `social-posts.md`, six LinkedIn and X posts from our own
  site's report (scanned 9 Nov 2026: 16 of 100, 0 of 12 AI answers, 5 missing questions) and our
  own live pages, posted Mon, Wed and Fri from 30 Nov to 11 Dec. No aggregate scan figures until
  trust-compliance clears them on #2693. The owner re-checks each number against the live report
  on the morning of the post.

- 2026-11-15: week-0 resources drafted (#2689): R4 `scripts.md`, R5 `offer-sheet.md`, R6
  `walkthrough-video.md`, R8 `setup-call.md`, R12 `check-ins.md`, R14 `price-anchors.md`. Owner ruled
  D6 (no partner or affiliate channel in the first 50; partner offer, R11 and web-designer steps
  deferred to Phase 2) and D7 (tagged links per channel; channel-link table added; storing the ref
  is a separate engineering issue). Found: WordPress publishing is off on production
  (`WORDPRESS_CONNECT`), so WordPress sites connect by subdomain and G1's second walk is a
  WordPress-run site on a subdomain. The stack's three price anchors were replaced by sourced ones.

- 2026-11-15: owner ruled D1–D5 (D5 keeps the ceiling, so outreach is staggered and Product Hunt waits).
- 2026-11-15: folder created from the growth plan (2026-11-11) and the Founding 50 research.
