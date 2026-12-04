# R16: Lead mail "Launch price ends 15 Jan" (draft copy only)

**Audience:** people who asked for the free page for their domain, gave an email address, and have
not bought. A free scan on its own takes no email (SPEC §1 *One field*), so a person who only ran a
scan cannot be mailed; they see the launch line on their report instead (`offer.launch.days`).
**Single message:** the launch price ends at 23:59 UTC on 15 Jan 2027, and starting before then
keeps €49 a month. **Call to action:** one button, "Start ReachKit €49", to their own report.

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

Subjects are sentence case and headings Title Case (SPEC §1), so the heading has its own key.

| Key | Text |
|---|---|
| `mail.launchEnds.subject` | The launch price ends {endsOn} |
| `mail.launchEnds.preheader` | Start by 23:59 UTC on {endsOnFull} to keep {price} a month. |
| `mail.launchEnds.heading` | The Launch Price Ends {endsOn} |
| `mail.launchEnds.line` | You asked for a free page for {domain}. ReachKit’s launch price ends at 23:59 UTC on {endsOnFull}. Start by then and you keep {price} a month for as long as you stay. New customers pay {listPrice} a month from {listFrom}. |
| `mail.launchEnds.extras` | Start by then and you also get a video of your report from the founder, and two check-ins after you start. |
| `mail.launchEnds.close` | Your report and your first page stay yours either way. This is the only mail about it. |
| `mail.launchEnds.action` | reuse `mail.nurture.action`: "Start ReachKit {price}" |
| `mail.reason.launchEnds` | Sent once, because you asked for a free page for {domain}. Opt out of all follow-up: one link, every domain, for good. |

Rendered on 11 Jan, it reads:

> **The Launch Price Ends 15 Jan**
>
> You asked for a free page for example.com. ReachKit's launch price ends at 23:59 UTC on
> 15 Jan 2027. Start by then and you keep €49 a month for as long as you stay. New customers pay
> €79 a month from 16 Jan 2027.
>
> Start by then and you also get a video of your report from the founder, and two check-ins after
> you start.
>
> Your report and your first page stay yours either way. This is the only mail about it.
>
> [Start ReachKit €49]

The button opens the reader's own report, `https://reachkit.app/scan/{domain}`, where the offer card
with the date sits at the foot. (The nurture's button opens `/pricing`; the report is where this
reader's own pages are.)

## How it differs from the three nurture mails (so it repeats none)

| Mail | Says | This mail |
|---|---|---|
| Touch 1, 24 h, "The rest of your pages" (`mail.nurture.body.1`, `mail.ts:87`) | Page 1 is yours; up to 7 pages a week; each goes live unless you stop it; the price | No pace, no product line. Only the date |
| Touch 2, 72 h, "What changes once the pages ship" (`mail.nurture.body.2`, `mail.ts:88`) | Each page targets a search competitors answer; the Monday scan | Nothing about how it works |
| Touch 3, 168 h, "One last note about your report" (`mail.nurture.body.3`, `mail.ts:89`) | The last follow-up; report and page stay yours; the price | Says only that it is the one mail about the date. Its "stay yours" line is kept short, as the reassurance it closes on |

The new facts are the date with its time and zone, €79 for new customers, and the launch extras. A
nurture mail sent before 16 Jan names the date through `mail.offer.price` (`offer.ts:124`), but none
names €79, the time or the extras, and a lead whose touches ended before 4 Dec has never seen the
date at all.

## Never in this mail

- The money back. SPEC §1 *30-day money back* keeps it off every mail; it lives on the offer card the
  button opens.
- A count, "spots", "last chance", "%", "save", "was", or €79 without "new customers".
- A ranking or result promise, or a figure from their report (it may have moved since).

## What to measure

Payments from the eligible list between the send and 23:59 UTC on 15 Jan: `paid` events, matched by
`leads.converted_at` in that window, at 0¢. Compare with the same list's payments from 4 to 8 Jan.
Opt-outs from this mail, from the suppression store. No fourth analytics event is asked for.
