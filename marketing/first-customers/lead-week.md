# R17: One week of leads, ten minutes a day, no ad spend

**Audience:** the owner. **Message:** a short, fixed daily habit that brings free scans before the
launch price ends. **Call to action in everything sent:** run the free scan on your own site.

From the commercialization `Offer, Hormozi pass` on #3645 §6 (lead side): warm outreach first (the
first of Hormozi's Core Four), the free scan as the lead magnet, then content. No ads, no cold
email (D11), no paid tool. Ten minutes a day is the floor; the Rule of 100 (`icp-and-sources.md`)
is the ceiling when there is more time.

## Owner to do

- [ ] Start on any Monday. Suggested: Mon 7 Dec 2026. Run the week again each week until 15 Jan
      2027, starting each week from Day 1 with the next names on the list.
- [ ] You send and post everything. Nothing here is sent by an agent.
- [ ] Keep names, numbers and replies in the private tracker (`leads.csv` columns), never in the repo.
- [ ] Never scan anyone's site for them: every scan is a public card on `/scans` (README rule 2).

## The week

| Day | 10 minutes | Uses | Done when |
|---|---|---|---|
| 1 Mon | **List 20 warm contacts** who own a business website: phone, WhatsApp, LinkedIn 1st-degree (titles Founder, Owner, Managing Director). Score each quickly (`icp-and-sources.md`). Mark WordPress-run sites 0 | `icp-and-sources.md` › *Warm outreach* | 20 rows in the tracker |
| 2 Tue | **Send 5 founder notes**, each to one person, with their channel tag | `launch.md` › *The founder note* | 5 sent, `first_contact` filled |
| 3 Wed | **Post the launch post** on LinkedIn and X (once the owner has ruled D13). Then send 3 more founder notes | `launch.md` | Post live; 8 notes sent in all |
| 4 Thu | **One walkthrough.** For anyone who ran their scan, record the 5-minute video of their report and send it with script 3. If nobody has, send 5 more founder notes | `walkthrough-video.md`; `scripts.md` §3 | 1 video sent, or 13 notes in all |
| 5 Fri | **Ask for introductions.** Message 5 people who don't own a website but know many who do (an accountant, a coworking host, a former colleague): "Who do you know who owns a business website and never has time for marketing? Could you send them this: https://reachkit.app/?ref=referral" | Hormozi's lead getters; `check-ins.md` › *The referral itself* | 5 asks sent |
| 6 Sat | **Day-3 follow-ups** to Tuesday's notes with no reply, one new thing each. Reply to comments on the launch post | `scripts.md` §4; `social-posts.md` › *Replies* | Every Tuesday note followed up once |
| 7 Sun | **Count and decide.** Fill the README Progress row: contacts, replies, scans, calls, paying. Read the tagged scans and payments | README › *Progress*; `docs/RUNBOOK.md` §8 | Next week's Day 1 list chosen |

The day-7 follow-up (`scripts.md` §5) for each person falls in the next week's Day 2 slot. Then stop
writing to them.

## Rules for the week

- One ask per message: the free scan. The price and the date are the reason, never the ask.
- Say the launch words only (`offer.md` › *Words*): €537 of work every month, for €49, locked for as
  long as you stay if they start by 23:59 UTC on 15 Jan 2027; €79 for new customers from 16 Jan
  (€360 a year); the founder's extras for the first 20. No guessed count, no "was", no "%".
- Anyone who says no: `opted_out_on` in the tracker, and never write again.
- From 16 Jan 2027 the founder note's last paragraph and the launch post are false: stop them.

## What to measure (0¢)

| Measure | Where |
|---|---|
| Contacts, replies | The private tracker |
| Scans by channel (`whatsapp`, `linkedin`, `email`, `x`, `referral`) | `scans.ref`, the first query in `docs/RUNBOOK.md` §8 |
| Payments by channel | The second query in `docs/RUNBOOK.md` §8; ask every payer where they heard of us (`heard_from`) |
| Scans and payments in total | `scan_started` and `paid` in PostHog |
| Pages live for new customers | `draft_published` in PostHog; `/app/review` › Pages |

**The deciding number:** free scans from warm contacts in the week. If a whole week brings none,
change the note before sending more of it: the first line or the ask, never the offer.
