# R16: Lead mail "Launch price ends 15 Jan" (draft copy only)

**Audience:** people who asked for the free page for their domain, gave an email address, and have
not bought. A free scan on its own takes no email (SPEC §1 *One field*), so a person who only ran a
scan cannot be mailed; they see the launch line on their report instead (`offer.launch.days`).
**Single message:** lock in €49 a month by 23:59 UTC on 15 Jan 2027 and save €360 every year you
stay. **Call to action:** one button, "Start Now for €49 a Month", to their own report.

**This file is copy only.** growth-marketing drafts the words. Nothing is built or sent from here.

## Owner to do

- [ ] **Rule D14 in the README first.** The privacy notice says today that an address given for the
      free page gets "up to three short follow-ups about that domain, sent at 24, 72 and 168 hours",
      and that "we send no marketing beyond the follow-ups described above and one mail 30 days after
      a cancelled plan ends" (`legal.privacy.body` §2 and §3, `src/lib/presentation/copy/keys/chrome.ts:159`).
      Sending this mail as things stand would make that page untrue. Pick one:
      1. **Send it:** the privacy notice gains this one mail in §2 and §3 in the same pull request
         that builds it, before the send date. Recommended.
      2. **Don't send it:** the report's own countdown line and the nurture mails' launch price carry
         the date, and this file is closed.
- [ ] If yes: open the issue for customer-success and an engineer (below), and approve the send date.
- [ ] Count the eligible leads first (a 0¢ read of the `leads` table, filtered as below). Write the
      count in the README Progress table. No address ever goes in the repo.

## Who builds the send (if D14 is yes)

| Who | Does |
|---|---|
| `customer-success` | Owns the mail as a lead-mail kind (ADR-041 ground, beside the nurture and the win-back): the audience filter, the send rule, and that it does not crowd the nurture touches. Reviews these strings |
| `product-manager` | Makes the issue buildable: the privacy notice change, the strings, the one send |
| `ux-designer` | Reads the built mail (PROCESS rule 8: a mail is a customer-facing surface) |
| `engineer` | Builds one new mail kind in `src/lib/mail/kinds.ts` and a template next to `src/lib/mail/templates/nurture/index.ts`, registered `stoppable: 'opt-out'` like the nurture; the copy keys below in `src/lib/presentation/copy/keys/mail.ts`; the privacy notice lines; and a one-off send at the time below. The figures and the date come through the existing slots (`LAUNCH_SLOTS`, `priceAt`), never typed |

## Who gets it (the filter)

Every row must hold, read at send time:

1. A `leads` row with a delivered free page (`page_delivered_at` set).
2. Not converted (`converted_at` null) and no account for that address.
3. Not opted out and not suppressed (`suppressionState` returns `send`; a spam complaint counts as
   an opt-out, SPEC §8 *One-click unsubscribe*).
4. No nurture touch sent to that address in the 72 hours before the send, so two mails never land
   in the same few days.
5. One mail per address, even with several domains: the most recent delivered domain is the one
   named.
6. Owner, test and fixture addresses excluded.

## When

**Once, on Monday 11 Jan 2027 at 09:00 UTC.** That falls in the last week (from 23:59 UTC on 8 Jan),
when the site itself counts down, and leaves four working days. Never sent on or after 16 Jan; a
send job that starts late sends nothing.

## The strings (suggested copy keys, `src/lib/presentation/copy/keys/mail.ts`)

Subjects are sentence case and headings Title Case (SPEC §1), so the heading has its own key. Every
sentence is 15 words or fewer, two to a paragraph (`scripts/lib/plain-words.mjs`), counted by hand.
Every figure and date is a slot (`LAUNCH_SLOTS`, `priceAt`); none is typed.

| Key | Text |
|---|---|
| `mail.launchEnds.subject` | Lock in {price} a month by {endsOn} |
| `mail.launchEnds.preheader` | Start by 23:59 UTC on {endsOnFull} and save {yearSaving} every year you stay. |
| `mail.launchEnds.heading` | Lock In {price} a Month by {endsOn} |
| `mail.launchEnds.line` | You asked for a free page for {domain}. ReachKit can publish up to {weekPages} pages a week there, new or updated. |
| `mail.launchEnds.price` | Start by 23:59 UTC on {endsOnFull} to lock in {price} a month. New customers pay {listPrice} a month from {listFrom}, so you save {yearSaving} a year. |
| `mail.launchEnds.close` | Your report and first page stay yours either way. This is our only mail about the date. |
| `mail.launchEnds.action` | reuse `mail.nurture.action` (`mail.ts:536`): "Start Now for {price} a Month" |
| `mail.reason.launchEnds` | Sent once, because you asked for a free page for {domain}. Opt out of all follow-up: one link, every domain, for good. |

Rendered on 11 Jan, it reads:

> Subject: **Lock in €49 a month by 15 Jan**
>
> **Lock In €49 a Month by 15 Jan**
>
> You asked for a free page for example.com. ReachKit can publish up to 7 pages a week there, new
> or updated.
>
> Start by 23:59 UTC on 15 Jan 2027 to lock in €49 a month. New customers pay €79 a month from
> 16 Jan 2027, so you save €360 a year.
>
> Your report and first page stay yours either way. This is our only mail about the date.
>
> [Start Now for €49 a Month]

The button opens the reader's own report, `https://reachkit.app/scan/{domain}`, where the offer card
with the date sits at the foot. (The nurture's button opens `/pricing`; the report is where this
reader's own pages are.)

## How it differs from the three nurture mails (so it repeats none)

| Mail | Says | This mail |
|---|---|---|
| Touch 1, 24 h, "The rest of your pages" (`mail.nurture.body.1`, `mail.ts:87`) | Up to 7 pages a week, new or updated; the price and the date | One line of what they get, then the time, the zone and the €360 a year |
| Touch 2, 72 h, "What changes once the pages ship" (`mail.nurture.body.2`, `mail.ts:88`) | Each page targets a search competitors answer; the Monday scan | Nothing about how it works |
| Touch 3, 168 h, "One last note about your report" (`mail.nurture.body.3`, `mail.ts:89`) | Report stays yours; ReachKit can publish the rest; the price | Says it is the one mail about the date. Its "stay yours" line is the reassurance it closes on |

The new facts are the time and zone of the end, and the €360 a year. A nurture mail sent before
16 Jan says "€49 a month, not €79, if you start by 15 Jan" (`mail.offer.price`, `offer.ts:157`), but
none names the time or the yearly saving, and a lead whose touches ended before 4 Dec has never seen
the date at all.

The founder's extras are left out on purpose: a mail never mentions places (#3656 `Selling copy,
final` §9), and by 11 Jan some or all of the 20 may be taken. The report the button opens shows the
places as they stand.

## Never in this mail

- The guarantee. SPEC §1 *30-day money back* keeps it off every mail; it lives on the offer card the
  button opens.
- Founder places or any count, "last chance", "%", "was", €79 struck through or without "new
  customers", a saving not tied to the €79 new customers pay.
- A ranking or result promise, or a figure from their report (it may have moved since).

## What to measure

Payments from the eligible list between the send and 23:59 UTC on 15 Jan: `paid` events, matched by
`leads.converted_at` in that window, at 0¢. Compare with the same list's payments from 4 to 8 Jan.
Opt-outs from this mail, from the suppression store. No fourth analytics event is asked for.
