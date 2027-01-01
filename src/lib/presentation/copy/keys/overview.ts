// Overview's sentences.
import type { CopyPartition } from "../registry.ts";

export const OVERVIEW_COPY = Object.freeze({
  // ── The competitors.
  // §6.6's own "render the rivals' absolute numbers with `you: 0`" — the
  // word that names whose number the cold-start arm shows beside the rivals'.
  "overview.rivals.you": "you",

  // ── This week.
  "overview.week.title": "This Week",
  "overview.week.calendar-link": "See Why Each Page →",

  // ── The alerts. A page in review is the next page of the daily autopilot, not something to read before it can go out.
  "overview.alert.pending-veto": "{title} goes live on its own",
  "overview.alert.pending-veto.action": "Read or Edit",
  "overview.alert.needs-you": "{title} needs you before it can go out",
  "overview.alert.needs-you.action": "Open Settings › Pages",
  // The cause: one short line under the title, never a paragraph (§2.5's dim line).
  "overview.alert.needs-you.cause": "We couldn’t put this page on your site.",
  // The word for a page that is not waiting on a destination — one the writing rules stopped, or a
  // step that could not run. It is read and resolved on the page itself; "Reconnect" above is for a
  // delivery the founder must fix. The cause line for each cause is `publish.needs-you.*`, stated
  // from the page's own record.
  "overview.alert.needs-you.read": "Read the Page",
  // The veto panel's own line. `left` is how long the window has to run, from the draft's own
  // stored `veto_deadline` — never a number typed here.
  "overview.alert.pending-veto.due": "goes live in {left} unless you stop it",
  // A page in review with no veto window running: nothing publishes it on a clock, so the line
  // states no countdown.
  "overview.alert.pending-veto.no-window": "has no go-live time yet",
  // A technical issue the customer fixes (SPEC §9): its title is the check's own, its line the
  // severity word.
  "overview.alert.site-issue.action": "See the Fix",
  /* ── Site Fixes, the account's view of the checks it fixes */
  "overview.issues.title": "Site Fixes",
  "overview.issues.lead": "Optional. Send these to whoever runs your website.",
  "overview.issues.found": "Found {date}.",
  "overview.issues.empty": "Nothing to fix. We read {count} pages on {date} and check again on {next}.",
  "overview.issues.unscanned": "Your site hasn’t been checked yet. What the first check finds shows here.",
  "overview.issues.site": "Applies to the whole site.",
  "overview.issues.seconds": "{seconds} s",
  "overview.issues.slow-note": "Each took {seconds} seconds or more, twice.",
  "overview.issues.unnamed": "This check counted pages with a problem but kept no list of them.",
  "overview.issues.read": "Your site, {count} pages read",
  "overview.issues.fine": "pages with nothing to fix",
  "overview.issues.affected": "{pages} pages have a problem.",
  "overview.issues.affected.one-page": "One page has a problem.",
  "overview.issues.ours": "Your ReachKit pages are checked before they go live.",
  "overview.issues.share": "{count} of {over} pages",
  "overview.issues.fix": "The fix:",
  "overview.issues.pages": "The {count} Pages",
  "overview.issues.pages.one": "The Page",
  "overview.issues.back": "Back to Site Fixes",
  // Where ReachKit hosts the blog and the main site does not link it: Site Fixes' row. The connected mail asks for the same link.
  "check.blog-link.title": "Link your pages from your website",
  "check.blog-link.fix": "Paste this in your website’s menu or footer, so visitors and Google can reach {host}.",
  "check.blog-link.fix.not-followed": "Google is asked not to follow your link to {host}. Remove nofollow, sponsored or ugc from it, or paste this one instead.",
  "check.blog-link.next": "We look for it again on {next}.",
  "check.blog-link.anchor": "Blog",
  "check.blog-link.field": "Menu link",
  "check.blog-link.feed": "On WordPress, also paste this in an RSS block on your home page or footer. It links your newest pages by itself.",
  "check.blog-link.feed.field": "Feed address",

  // ── The one supply statement Overview may make, resolved in this order.
  "overview.supply.exhausted": "Every page worth writing now is planned. Monday’s check looks for more.",
  // Zero supply over a market that was never measured is not "no pages left".
  "overview.supply.unmeasured": "We haven’t found enough searches for your market yet. Name a broader one in Settings and we’ll check again.",
  // Zero supply because the pass that should have filled it stopped on a ceiling.
  "overview.supply.measuring": "We’re still checking your market, so no pages are planned yet. Nothing is needed from you.",
  "overview.supply.short": "Less than a week of pages is left. Monday’s check looks for more.",
  // The depth is a week and its spares, not a month.

  // The detail screens' names.
  "overview.tab.rivals": "Competitors",

  // ── The page waiting for review. "Stop this page" is the product's word on every screen and in every mail (SPEC §4 · §7); "veto" stays internal.
  "overview.waiting.stop": "Stop This Page",
  // Every action answers (SPEC §4): the two words the control says back, on the screen, in place of
  // silence.
  "overview.waiting.stopped": "Stopped. This page won’t go live.",
  "overview.waiting.stop-refused": "Not stopped: this page may already be going live. You can still stop it in This Week.",

  // ── The search words Competitors and On Google share: what is done this week.
  "overview.search.status.live": "Page is live",
  "overview.search.doing.today": "Goes live today",
  "overview.search.doing.page": "Page {day}",

  // ── A live page's state on Google. A dash alone reads as "none"; the first says why the cell is empty.
  "overview.google.unmeasured.sr": "Not measured",
  "overview.google.line.added": "Added by Google. Not shown in a search yet.",
  "overview.google.line.visited": "Visited by Google {date}. Not shown yet.",
  "overview.google.line.unvisited": "Not visited by Google yet.",
  "overview.google.line.unchecked": "Not checked yet. Next check {date}.",
  "overview.google.line.unread": "Not checked on Google.",
  "overview.google.blog-link": "We found no link Google can follow from your website to {host}. Copy one in Site Fixes.",
  "overview.google.unread": "We couldn’t check Google this week. These are the places from {date}.",

  "overview.detail.show-all.searches": "Show All {n} Searches",
  // Against Competitors' detail (plate O5): competitors are read on Google's first page, the site to place 100.
  "overview.rivals.lead": "Your {m} main searches on Google, you beside each competitor. Bold is Google’s first page.",
  "overview.rivals.failed": "We couldn’t check Google this week. These are the places from {date}.",
  "overview.rivals.first": "First page on",
  "overview.rivals.first.you": "{n} of {m}",
  "overview.rivals.started": "You started at {k}",
  "overview.rivals.moved": "{n} searches changed",
  "overview.rivals.moved.one": "1 search changed",
  "overview.rivals.col.search": "Search",
  "overview.rivals.col.volume": "Searches a Month",
  "overview.rivals.col.you": "You",
  "overview.rivals.col.doing": "What We’re Doing",
  "overview.rivals.off-page.sr": "Not on page 1",
  "overview.rivals.map": "Map",
  "overview.rivals.caption.map": "Map means Google’s map listings at the top of the page.",
  "overview.rivals.caption.volume": "A dash under Searches a Month means not measured.",
  "overview.rivals.caption": "A dash for a place means not on page 1. Where we have your place further down, we show it.",
  // Questions with the business's own name are answered about it, so they are not counted.
  "overview.rivals.ai": "AI answers to your market’s questions that mentioned each, last {w} weeks: {list}, of {m}. Questions with your business name are left out.",
  // The hosted pages' readers, on a live page's screen.
  "overview.answers.visits.label": "Visits from AI",
  "overview.answers.who.title": "Which AI Read and Sent Visits",
  "overview.answers.who.reads": "Reads",

  // ── The AI engines that read the hosted pages. ChatGPT is `ai-answers.engine.chatgpt`: a second spelling of it would be the second place the product speaks.
  "overview.blog.engine.perplexity": "Perplexity",
  "overview.blog.engine.claude": "Claude",
  "overview.blog.engine.gemini": "Gemini",
  "overview.blog.engine.copilot": "Microsoft Copilot",
  // A card that was measured and counted no tracked rival anywhere says so once, in place of a row
  // of empty bars, and the rivals neither card counted are named under them (SPEC §4).
  "overview.rivals.first-page.none": "None of your competitors is on Google’s first page here.",
  "overview.rivals.first-page.none.holders": "None of your competitors is on Google’s first page here. Most often there: {holders}.",

  // A card whose reading the pass never took. It claims nothing about the
  // rivals; it says what is true of the measurement.
  "overview.rivals.card.unmeasured": "Not checked yet. The first Monday check fills this in.",

  // What ReachKit is doing about one of the twelve; the site already on page 1 with nothing planned is "Page is live".
  "overview.rivals.status.in-review": "Page scheduled",
  "overview.rivals.status.up-next": "Up next",
  "overview.rivals.status.needs-page": "Needs a page on your main site",
  "overview.rivals.status.none": "No page scheduled",

  // SPEC §5: Overview while the address waits for its DNS record. No line names a go-live time:
  // none is true until it is live. No day is known where the address's start was not stored: the
  // screen's name alone.
  "overview.connect.eyebrow.plain": "Overview",
  "overview.connect.day": "Overview · day {n}",
  "overview.connect.head": "Your Pages Wait for Your Website",
  "overview.connect.head.ready": "Your First Page Is Ready",
  "overview.connect.lead": "They go live once your website is connected. Everything else runs on its own.",
  "overview.connect.lead.ready": "It goes live once your website is connected.",
  "overview.connect.eyebrow": "Needs you",
  "overview.connect.title": "Connect Your Website",
  "overview.connect.title.securing": "We’re Making Your Address Secure",
  "overview.connect.head.broken": "Visitors Can’t Open Your Pages",
  "overview.connect.title.broken": "Check the Line You Added",
  "overview.connect.check": "Check Connection Now",
  "overview.connect.checked": "Last checked {time}.",
  "overview.connect.unchecked": "Not checked yet.",
  "overview.connect.page.eyebrow": "Ready to go live",
  "overview.connect.page.read": "Read or Edit It →",
  "overview.connect.waiting": "We’ve written your first page. We write the rest once you’re connected.",
  "overview.connect.progress": "Progress shows here once your first page is live.",

  // SPEC §4 — the first day after setup: Overview shows the pass's named steps in the hero and
  // skeletons for the week, and fills in when the pass ends.
  // "First measured Monday {date}" is not here: `overview.tile.score.first-due` already says it,
  // and one fact has one wording.
  "overview.first-day.mail": "We’ll email you when it’s written. You can edit or stop it before it goes live.",
  "overview.first-day.week": "Your week is planned when the first check finishes.",

  /* ── The owner's screens' eyebrow, and what the owner's daily digest calls each cost ── */
  "overview.costs.eyebrow": "Owner only",
  "overview.costs.segment.free": "Free scans",
  "overview.costs.segment.test": "Test domains",
  "overview.costs.segment.box": "Box tests",
  "overview.costs.activity.free_scan": "Free scan",
  "overview.costs.activity.onboarding": "First full scan",
  "overview.costs.activity.weekly": "Weekly scan",
  "overview.costs.activity.topup": "Weekly top-up",
  "overview.costs.activity.draft": "Pages",
  "overview.costs.activity.rescore": "Repeat full scan",
  "overview.costs.activity.test": "Test domain",
  "overview.costs.activity.box": "Box test",
  "overview.costs.vendor.dataforseo": "DataForSEO",
  "overview.costs.vendor.anthropic": "Anthropic",
  // ── Today's page and the ladder: each step is the stored reading's own.
  "overview.today.eyebrow": "Goes live today at {time}",
  "overview.today.eyebrow.tomorrow": "Goes live tomorrow at {time}",
  "overview.today.eyebrow.on": "Goes live {day} at {time}",
  "overview.today.stop-note": "Stop: it won’t go live, and we won’t write this topic again. Your other pages are not affected.",
  "overview.today.stop-note.update": "Stop: your live page stays as it is, and we won’t write this topic again. Your other pages are not affected.",
  // ── The head, this week's pages, the site-fix line and the states without a today card.
  "overview.head.eyebrow": "Week {n} · {day}",
  "overview.head.title": "Nothing Needs You This Week",
  "overview.head.lead.chosen": "This week’s {n} were picked today.",
  "overview.head.lead.chosen.one": "This week’s page was picked today.",
  "overview.head.lead.chosen-on": "This week’s {n} were picked {date}.",
  "overview.head.lead.chosen-on.one": "This week’s page was picked {date}.",
  "overview.head.lead.checked": "Checked {date}.",
  "overview.head.lead.week1": "Your first {n} were picked {date}. Google and AI are first checked {next}.",
  "overview.head.lead.first-check": "Google and AI are first checked {date}.",
  "overview.head.lead.last-check": "Google and AI were last checked {date}.",
  "overview.head.first-live": "Your first page went live {date}.",
  "overview.week.summary": "{live} live, {left} to come",
  "overview.week.next": "Next Monday, {date}, we pick the next {n}.",
  "overview.fixes.line": "{n} fixes for your own site.",
  "overview.fixes.line.one": "One fix for your own site.",
  "overview.fixes.optional": "Optional.",
  "overview.fixes.see": "See the Fixes →",
  "overview.today.live": "Today’s page went live at {time}.",
  "overview.paused.action": "Turn Publishing On",

  // ── Overview's four tiles. A week down is information, never an alarm.
  "overview.tiles.label": "Your results",
  "overview.tile.pages.name": "Pages Live",
  "overview.tile.of": "of {m} pages",
  "overview.tile.of.one": "of 1 page",
  "overview.tile.pages.new": "{n} new in 7 days",
  "overview.tile.pages.none.of": "None live yet",
  "overview.tile.pages.none.change": "First page goes live {day}",
  "overview.tile.google.name": "On Google",
  "overview.tile.google.shown": "Shown {n} times in 28 days",
  "overview.tile.google.shown.one": "Shown once in 28 days",
  "overview.tile.google.shown.none": "Not shown in a search in 28 days",
  "overview.tile.google.visited": "{c} visited by Google · Google’s counts start {date}",
  "overview.tile.google.visited.not-in": "{c} visited by Google · Google’s counts are not in yet",
  "overview.tile.google.counts-start": "Google’s counts start {date}",
  "overview.tile.google.not-in": "Google’s counts are not in yet",
  "overview.tile.google.no-console": "We’re still setting up Google’s counts",
  "overview.tile.google.none.of": "No live pages yet",
  "overview.tile.ai.name": "Read by AI",
  "overview.tile.ai.window": "In the last 28 days",
  "overview.tile.ai.named": "Mentioned in {k} AI answers",
  "overview.tile.ai.named.one": "Mentioned in 1 AI answer",
  "overview.tile.visits.name": "Visits",
  "overview.tile.visits.of": "in 28 days",
  "overview.tile.visits.since": "since {date}",
  "overview.tile.visits.google": "{c} from Google",
  "overview.tile.visits.due": "Counting starts when your first page goes live.",
  "overview.tile.visits.clicks": "{c} clicked through to you",
  "overview.tile.visits.clicks.one": "1 clicked through to you",
  "overview.tile.visits.clicks.none": "No clicks through to you yet",
  "overview.tile.unread.visits": "visits",
  "overview.rivals.start": "Starting point, scan {date}",
  "overview.tile.trend.label": "{name}, last {weeks} weeks",
  "overview.tile.trend.shown": "Times shown on Google",
  "overview.tile.trend.gap": "no data",
  "overview.tile.change.up": "Up {n} on last week",
  "overview.tile.change.down": "Down {n} on last week",
  "overview.tile.change.unread": "We couldn’t check {what} this week.",
  "overview.tile.unread.ai": "AI app reads",
  "overview.tile.due.of": "Not counted yet",
  "overview.tile.due.change": "First check {date}",
  "overview.tile.due.sr": "Not counted yet",
  "overview.tile.short.pages": "Pages",
  "overview.tile.short.google": "Google",
  "overview.tile.short.ai": "AI",
  "overview.tile.short.visits": "Visits",
  "overview.detail.checked": "Checked {date}",

  // ── What the first check read of the business, asked once; the rows' names are Settings' own.
  "overview.business.title": "Did We Get Your Business Right?",
  "overview.business.lead": "We write your next pages from this.",
  "overview.business.confirm": "Yes, That’s Right",
  "overview.business.confirmed": "Saved. Change it any time in Your Business or Settings › Market.",
  "overview.business.sells.none": "We couldn’t tell from your website.",
  "overview.business.competitors.none": "We found none. Add one if you know its website.",
  "overview.business.competitors.unchecked": "Not checked yet. We look again on {due}.",
  "overview.business.first-page": "Your first page already uses this.",
  "overview.business.first-page.open": "Read or Stop It",

  // ── A changed business fact, beside the Monday mail's own words for it.
  "overview.facts.going": "This change is going live now, so it can’t be stopped. Once it’s done, you can edit any page yourself.",
  "overview.facts.refused": "That didn’t work, so this change is still planned. Press Stop This Change again.",
  "overview.facts.row.was": "Page said before",

  // ── The place words the Pages screen and a page's own state.
  "overview.place.up": "Place {n}, up {k}",
  "overview.place.down": "Place {n}, down {k}",
  "overview.place.new": "Place {n}, new this week",
  "overview.place.same": "Place {n}, same for {k} weeks",
  "overview.place.gsc": "About place {n}, from your Search Console",
  "overview.place.other": "{place}, for “{search}”",
  "overview.place.none": "Not shown yet",

  // ── The owner's walk with one test customer.
  "overview.walk.title": "Test Customer",
  "overview.walk.lead": "One pretend customer for the whole app. Its scans and pages are copies of our own, so nothing is bought.",
  "overview.walk.kept": "Its mails come only to you, and its pages are hidden from search engines.",
  "overview.walk.none": "There is no test customer.",
  "overview.walk.start": "Start a Test Customer",
  "overview.walk.unread": "The test customer could not be read just now. Open this page again in a minute.",
  "overview.walk.how": "Copy the first address into a private window. Go on as a visitor there, giving only the mail address below.",
  "overview.walk.real-money": "Pay only from the free page there. The offer bar and Pricing lead to the real checkout, which takes real money.",
  "overview.walk.site": "Start here",
  "overview.walk.address": "Mail address",
  "overview.walk.started": "Started",
  "overview.walk.signed-in": "Signed in",
  "overview.walk.signed-in.no": "Not yet",
  "overview.walk.next.title": "Next Step",
  "overview.walk.next.due": "Due {when}. Going there now moves the test customer’s own dates.",
  "overview.walk.next.go": "Go to the Next Step",
  "overview.walk.step.lead_page": "Send the free page",
  "overview.walk.step.lead_mail": "Send the next follow-up mail",
  "overview.walk.step.open_account": "Open the account as if it were paid",
  "overview.walk.step.setup_reminder": "Send the next setup reminder",
  "overview.walk.step.publish": "Publish the first page",
  "overview.walk.step.live_check": "Check the live page and send its mail",
  "overview.walk.step.monday": "Run Monday’s scan",
  "overview.walk.step.monday_mail": "Send Monday’s mail",
  "overview.walk.step.end_access": "End the plan and send its mail",
  "overview.walk.step.winback": "Send the win-back mail",
  "overview.walk.do.lead_page": "The page did not come. This writes it again and sends its mail.",
  "overview.walk.do.lead_mail": "Open the last mail’s link in the private window first. If no new mail comes, all follow-ups are sent.",
  "overview.walk.do.open_account": "The sign-in link comes by mail after this step.",
  "overview.walk.do.setup_reminder": "Finish setup in the private window at any time.",
  "overview.walk.do.setup_reminder.unopened": "Copy the link from the sign-in mail into the private window, then finish setup there.",
  "overview.walk.do.publish": "Look at the page in the private window first. You can edit or stop it there.",
  "overview.walk.do.live_check": "Open the live page from Pages in the private window first.",
  "overview.walk.do.monday": "Look at Overview in the private window first, to compare it after the scan.",
  "overview.walk.do.monday_mail": "Look at the new week on Overview in the private window first.",
  "overview.walk.do.end_access": "This ends the plan here. To try a customer’s own cancel, use Settings in the private window instead.",
  "overview.walk.do.winback": "Nothing to do in the private window. When the mail comes, open its link there.",
  "overview.walk.waiting.website": "Enter the website and the mail address in the private window. This page shows when both are in.",
  "overview.walk.waiting.page": "The free page is being written. This page shows when its mail is out.",
  "overview.walk.waiting.page_unstored": "We hold no published page of our own to copy. Delete the test customer and start again once we do.",
  "overview.walk.waiting.scan_stopped": "The scan did not finish. You can delete the test customer now and start again.",
  "overview.walk.waiting.setup": "Every reminder is sent. Finish setup in the private window.",
  "overview.walk.waiting.first_scan": "The first scan is running. This page shows when it ends.",
  "overview.walk.waiting.week": "Monday’s scan cannot run before {when}, when the new week starts. Nothing was changed.",
  "overview.walk.waiting.weekly_scan": "Monday’s scan is running. This page shows when it ends.",
  "overview.walk.waiting.finished": "Every step is done. Delete the test customer when you are finished.",
  "overview.walk.pay.title": "Pay With a Test Card",
  "overview.walk.pay.ready": "On the free page in the private window, press the button with the price.",
  "overview.walk.pay.open": "The checkout is open. Press the button on the free page again to get back to it.",
  "overview.walk.pay.card": "Pay with 4242 4242 4242 4242, any later date and any code.",
  "overview.walk.pay.none": "The button on the free page opens nothing yet.",
  "overview.walk.pay.paid": "The test payment is in and the account is opening. If this stays, resend the payment’s event in Stripe.",
  "overview.walk.pay.price": "The price in Stripe’s test mode is missing or wrong. It must be {price} a month, tax included.",
  "overview.walk.pay.coupon": "The coupon {coupon} in Stripe’s test mode is missing or wrong. It must take {saving} off, forever.",
  "overview.walk.pay.unread": "Stripe’s test mode did not answer. Check the test key in Vercel, then open this page again.",
  "overview.walk.pay.missing": "To pay with a test card instead, set these in Vercel and deploy. Each is missing or wrong:",
  "overview.walk.pay.missing.STRIPE_TEST_SECRET_KEY": "The secret key of Stripe’s test mode, as {name}",
  "overview.walk.pay.missing.STRIPE_TEST_LIST_PRICE_ID": "The price’s ID in Stripe’s test mode, as {name}",
  "overview.walk.pay.missing.STRIPE_TEST_WEBHOOK_SECRET": "The signing secret of the test webhook, as {name}",
  "overview.walk.mails.title": "Mails Sent",
  "overview.walk.mails.none": "None so far.",
  "overview.walk.mail.magic-link": "Sign-in link",
  "overview.walk.mail.report": "Free report",
  "overview.walk.mail.first-page": "Free page",
  "overview.walk.mail.first-page-unavailable": "No free page",
  "overview.walk.mail.nurture": "Follow-up",
  "overview.walk.mail.setup-reminder": "Setup reminder",
  "overview.walk.mail.account": "Account notice",
  "overview.walk.mail.draft-ready": "Page to review",
  "overview.walk.mail.published": "Page is live",
  "overview.walk.mail.weekly": "Monday’s mail",
  "overview.walk.mail.cancellation": "Plan ended",
  "overview.walk.mail.win-back": "Win-back",
  "overview.walk.mail.web-person": "Steps for a web person",
  "overview.walk.mail.ops": "Owner’s alarm",
  "overview.walk.mail.other": "Another mail",
  "overview.walk.unstored.title": "Steps With No Stored Result",
  "overview.walk.unstored.lead": "We hold no finished result of our own to copy for these. They were skipped, and nothing was bought.",
  "overview.walk.unstored.scan_first": "First scan",
  "overview.walk.unstored.scan_weekly": "Monday’s scan",
  "overview.walk.unstored.free_page": "Free page",
  "overview.walk.unstored.topics": "New topics to write about",
  "overview.walk.unstored.article": "Article for a day",
  "overview.walk.unstored.other": "Another paid step",
  "overview.walk.delete": "Delete the Test Customer",
  "overview.walk.delete.title": "Delete the Test Customer?",
  "overview.walk.delete.sub": "Its account, pages and every row go for good.",
  "overview.walk.delete.keep": "Keep It",
  "overview.walk.delete.failed": "The delete did not finish. Press again in a minute, and leave Stripe’s test values set.",
  "overview.walk.delete.held": "You can delete it when its page or scan is done, or from {when}.",
}) satisfies CopyPartition;
