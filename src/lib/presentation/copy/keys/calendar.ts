// BUILD §4.6 — the calendar's sentences, inside the app shell (BUILD §4.4).
//
// `calendar.empty.page-held` is not a rewording of `calendar.empty.page-cannot-go-live`: that line
// says a page can no longer go live, and a held page still publishes. `calendar.head` never promises
// a page every day: a day is filled only by an opportunity that passes readiness.
import type { CopyPartition } from "../registry.ts";

export const CALENDAR_COPY = Object.freeze({
  // The CELL's line. The panel states the whole account, under
  // `calendar.empty.supply-exhausted` below.
  "cause.supply-exhausted": "nothing worth publishing",
  // Plan's lead, cut to the board's first two sentences (SPEC §0 ≤20 words).

  // §4.6's stage filter cards. `all` is a filter, not a stage.
  "calendar.stage.live": "Live",
  "calendar.stage.your-review": "Ready",
  "calendar.stage.scheduled": "Scheduled",
  "calendar.stage.planned": "Planned",
  "calendar.stage.needs-you": "Needs you",

  // Plan's seven days, each in one of five states, the stop control on
  // a page that can still be stopped, and the week's spares.
  "calendar.day.written": "Written",
  "calendar.day.stopped": "Stopped",
  "calendar.day.skipped": "Skipped",
  // A planned page a page on something new in the market moved: always its first planned day.
  "calendar.day.moved": "Moved from {day}",
  "calendar.day.moved.line": "This page moved from {from} to {to} to make room for “{search}”. Nothing is needed from you.",
  "calendar.pane.moved-out": "“{search}” was planned for {day}. It now waits for the next Monday check, on {date}.",
  "calendar.week.stop": "Stop This Page",
  // Why the week holds a page: its most specific reason, one line. A dated event in the news comes first.
  "calendar.week.why.news": "In the news since {day}: {event}",
  "calendar.week.why.ai-gap": "AI answers link a competitor",
  "calendar.week.why.linked-by-ai": "AI answers link your page on this topic",
  "calendar.week.why.works-here": "More of what works for you",
  "calendar.week.why.searched": "Searched every month",
  "calendar.week.why.asked": "Buyers ask this",
  "calendar.week.why.fit": "A close fit for your business",
  "calendar.spares.title": "backup pages",
  "calendar.spares.note": "used if a day’s page can’t be written",

  // §4.6's stage-appropriate actions.
  "calendar.action.read-full-page": "Read the Full Page",
  "calendar.action.view-live-page": "View Live Page",
  // Every written page is readable from the calendar, not only the one in
  // review. The review stage keeps §4.6's own word above, which asks for a
  // judgement; every other stage says plainly what the way in opens.
  "calendar.action.read-page": "Read the Page as Written",
  // A page waiting on delivery opens where the customer fixes it.
  "calendar.action.check-destination": "Open Settings › Pages",
  "calendar.action.skip": "Stop This Page",
  // SPEC §7: screens and mail say *Stop this page*; the key, the command, the
  // column and the route are all `veto`. The short form, because this control
  // stands in the day panel's two-column secondary row beside *Skip*.
  "calendar.action.veto": "Stop This Page",
  // SPEC §7, "every action answers": each write the day panel offers says what
  // became of the page, and only after the machine has answered.
  // One refusal sentence for every write: nothing moved. The machine's own
  // word for why (`not_a_transition`, a guard name) is never shown.
  "calendar.answer.refused": "That didn’t work, so the page is unchanged. Try again.",

  // An answer engine's standing: a chip beside its engine, each a statement of its own.
  "calendar.why.engine.names-you": "Mentions you",
  "calendar.why.engine.names-others": "Mentions competitors",
  "calendar.why.engine.names-no-one": "Names no one",
  "calendar.why.engine.no-answer": "No answer",

  // The plan reaches only the day before the next weekly pass: the one quiet
  // marker on the first date after it.
  "calendar.horizon.marker": "Planned a week ahead, closer to the day",

  // The remaining causes, and the one provenance line.
  "calendar.empty.instruction": "This date holds a fix on your own site. Only you can make it.",
  "calendar.empty.page-cannot-go-live": "The page for this date was stopped or taken down, so it won’t go live. No page replaces it.",
  // One held line per setting, since the app knows which it is; a host
  // waiting for its CNAME points at the record Settings shows.
  "calendar.empty.page-held": "We stopped our own work, so this page waited. It goes live, in turn, once we start again.",
  // The day panel's whole account of an exhausted supply. Its cell states the
  // first line alone, from `cause.supply-exhausted` above.
  "calendar.empty.supply-exhausted": "Nothing worth publishing on this date. The Monday check looks for more.",
  // A zero supply over a market that was never measured — the current scan
  // derived no questions, or the site has never held an opportunity — is not
  // "used up". Its own line, in the cell and the panel alike.
  "calendar.empty.supply-unmeasured": "We haven’t found enough searches for your market yet. Name a broader one in Settings and we’ll check again.",
  // A chip carrying this word leads the panel, so a date with no page is named
  // rather than left as a bare numeral.
  // Only the measured date: the month model carries no written, verified or
  // delivered time, and a timestamp is never invented to print.

  // §7's one statement of supply: the three arms of `supplyNotice`, in the
  // engine's own precedence (exhausted > short > arrival shortfall). Three
  // keys, because they are three different claims — supply is gone / supply
  // is running out / this month stops before the month does. `days` counts
  // days of pages, so it is a text slot carrying a numeral.
  "calendar.supply.exhausted": "Nothing worth publishing is left since {since}. The Monday check looks for more.",
  // The same claim where the moment it ran out cannot be read:
  // `SupplyNotice`'s `since` is `Date | null`. A variant without the clause,
  // never a blank: a date the product does not have is one it does not mention.
  "calendar.supply.exhausted.undated": "Nothing worth publishing is left. The Monday check looks for more.",
  // The same statement over a market that was never measured: there was
  // nothing to use up.
  "calendar.supply.unmeasured": "We haven’t found enough searches in your market to plan pages yet. Name a broader one in Settings and we’ll check again.",
  // The same zero while the market is still being measured — a pass
  // stopped on a ceiling, measured again.
  "calendar.supply.measuring": "We’re still checking your market, so no pages are planned yet. Nothing is needed from you.",
  "calendar.supply.short": "Only {days} pages are left. The Monday check looks for more.",
  // The depth is a week and its spares, not a month.
  // Why pages stall, as one line under the statement of supply; a rule's own name never reaches the customer.
  "calendar.supply.stalled": "We wrote {written} pages in the last 7 days. Our writing rules stopped {stopped}.",

  // §4.6's `done-when` row, from the acceptance test recorded when the
  // opportunity was created (§7: "top 20 for Q" / "named on question P" /
  // "gate passes"). Three forms, three keys: the test a page is judged
  // against is never rewritten, so the row must say which of the three it
  // is rather than a single line that fits none of them.
  "calendar.done-when.top20": "your page is on Google’s first two pages for “{query}”",
  // SPEC §4: the page is credited only where the answer cites the page
  // itself.
  "calendar.done-when.named-on": "an AI answer to “{question}” links this page",
  "calendar.done-when.gate-cleared": "the access check passes",

  // ── The day card and the day panel (SPEC §7) ─────────────────────────────
  //
  // Every cause has **two** forms: the ≤2-word hint the card carries, and the
  // whole account in the panel. The short form is never a truncation of the
  // long one, because two words cannot be a sentence cut in half.
  "calendar.empty.short.instruction": "Your fix",
  "calendar.empty.short.page-cannot-go-live": "Stopped",
  "calendar.empty.short.customer-change-holds-pages": "Held back",
  "calendar.empty.short.page-held": "Held back",
  // The two supply causes never reach a card — §7 states supply
  // once, at the top of the screen — but the map the card reads is total
  // over the causes, so a cause added to the union fails to compile rather
  // than drawing a blank word.
  "calendar.empty.short.supply-unmeasured": "No market yet",
  "calendar.empty.short.supply-exhausted": "No page",
  // ReachKit's own stop, where one is recorded for the day.
  "calendar.empty.short.reachkit-stopped": "We stopped",
  // A day the product cannot explain (SPEC §7): its own two words and its own
  // panel line, and neither says ReachKit stopped.
  "calendar.empty.short.unexplained": "No page",
  "calendar.empty.unexplained": "No page is planned for this date yet.",
  // The quiet marker, in the room a card has for it. The full line
  // (`calendar.horizon.marker`) is the panel's.
  "calendar.horizon.short": "Planned later",

  // What the page is: a new page, or an update of one the site already has
  // (SPEC §7, "a mark for an update"). The card carries the
  // mark and this word names it; the panel says it in full.
  "calendar.card.update": "Update",
  "calendar.card.new-page": "New page",

  // The panel's two section heads, and the one control that closes it.

  // This Week: the head, the week card, how the week was chosen, the day states and the
  // live pages.
  "calendar.eyebrow": "Week {n}",
  "calendar.title": "This Week’s {n} Pages",
  "calendar.title.one": "This Week’s Page",
  "calendar.title.none": "This Week’s Pages",
  "calendar.week.today": "Goes live today, {time}",
  "calendar.chip.new": "New",
  // Why the week holds a page, as a sentence from its most specific stored part.
  "calendar.reason.news": "{event}: reported on {date} by {a} and {b}. This page says what it means for your buyers.",
  "calendar.reason.ai-gap": "AI answers link to a competitor’s page for this question. Yours can answer it from your own work.",
  "calendar.reason.linked-by-ai": "An AI answer linked your page on this topic. This one builds on it.",
  "calendar.reason.works-here": "We do more of what works. Pages like this: {working} of {judged} judged working or climbing.",
  "calendar.reason.searched": "Buyers search for this every month.",
  "calendar.reason.asked": "Buyers ask this question before they buy.",
  "calendar.reason.fit": "A close fit for what your business offers.",
  "calendar.reason.fit.helps": "What your business offers helps with this search.",
  "calendar.reason.rising": "More people search for this lately: up {pct}% over the last 3 months.",
  "calendar.reason.rising.new": "New: Google started showing this question after {date}.",
  "calendar.reason.asked.where": "Google shows this question with the results for “{term}”, seen {date}.",
  "calendar.reason.ai-gap.prompt": "Asked “{prompt}”, AI answers mention {competitor} and not you.",
  "calendar.reason.fit-fact": "Your site says: “{passage}”. This page builds on it.",
  "calendar.reason.angle": "Its angle: {promise}. {gap} of Google’s top 5 results promise the same.",
  "calendar.reason.angle.one": "Its angle: {promise}. 1 of Google’s top 5 results makes the same promise.",
  "calendar.reason.angle.none": "Its angle: {promise}. None of Google’s top 5 results promise it.",
  "calendar.reason.new-site": "Your site shows up in few searches so far. Pages on what you offer and what buyers ask come first.",
  // The parts that lower a page's rank, said as a note and never as a reason it was picked.
  "calendar.reason.outsized": "This search is bigger than your site usually wins today. It’s in the week because nothing better-sized was ready.",
  "calendar.reason.no-footprint": "List and comparison pages do better once your site shows up in your market’s searches. Yours doesn’t yet, so this one ranked lower.",
  "calendar.reason.not-working-here": "{notMoving} of your pages like this haven’t moved in {weeks} weeks. This one ranked lower, and still made the week.",
  "calendar.day.held-for-fix": "Waiting on your fix: {fix}.",
  "calendar.day.held-for-fix.link": "Open This Fix in Site Fixes",
  "calendar.day.stopped.line": "Stopped by you on {day}. Other days are not affected.",
  // A past day's stored reason, one sentence per ending (`src/lib/publish/daily/day-reason.ts`).
  "calendar.day.reason.unsupported": "No page this day: it made a claim we could not prove from a source.",
  "calendar.day.reason.harm": "No page this day: it touched something we never publish on your site.",
  "calendar.day.reason.cap": "No page this day: we reached our own writing limit. Nothing is needed from you.",
  "calendar.day.reason.not-connected": "No new page this day. We write more once your website is connected.",
  "calendar.day.reason.homepage-waiting": "No new page this day. We write more once your website is live.",
  "calendar.day.reason.none-left": "No page this day: nothing worth publishing was left. The Monday check looks for more.",
  "calendar.day.reason.fault": "No page this day: a fault on our side stopped it, not anything you did.",
  "calendar.day.reason.unread": "No page went live this day. We have no record of why.",
  "calendar.day.reason.after-first": "No page this day, as planned. That leaves you time to edit or stop the next one.",
  "calendar.day.reason.setup-day": "Your setup day. Your first page comes next.",
  "calendar.day.reason.stopped": "You stopped this day’s page. Other days are not affected.",
  "calendar.day.written.past.line": "Written, but did not go live on its day.",
  "calendar.card.day.today": "Today, {day}",
  "calendar.live.showing": "Showing in results",
  "calendar.pages.link": "See All Live Pages",
  "calendar.head.line": "Chosen {date} · each goes live at {time} unless you stop it · next check {next}",
  "calendar.head.line.one": "Chosen {date} · goes live at {time} unless you stop it · next check {next}",
  "calendar.head.line.held": "Chosen {date} · next check {next}",
  "calendar.head.line.undated": "Each goes live at {time} unless you stop it · next check {next}",
  "calendar.head.line.one.undated": "Goes live at {time} unless you stop it · next check {next}",
  "calendar.head.line.held.undated": "Next check {next}",
  "calendar.day.writing": "Being written",
  "calendar.day.writing.line": "Being written now, started {time}",
  "calendar.day.merged.line": "We moved this page into “{title}”, and its old link leads there. Nothing is needed from you.",
  "calendar.day.moved-address.line": "We gave “{title}” a new address, and its old link leads there. Nothing is needed from you.",
  "calendar.day.restored.line": "It did worse on Google, so we undid this update on {day}. Your earlier version is live at the same address.",
  "calendar.day.withdrawn.line": "We took this page down on {day}. Nothing is needed from you.",
  "calendar.day.held.line": "This page was held back, so it did not go live on its day.",
  // The week's pages by type, in This Week's head.
  "calendar.week.mix": "This week: {mix}",
  "calendar.week.mix.listicle.one": "1 comparison",
  "calendar.week.mix.listicle": "{n} comparisons",
  "calendar.week.mix.how_to.one": "1 how-to",
  "calendar.week.mix.how_to": "{n} how-tos",
  "calendar.week.mix.documentation.one": "1 explainer",
  "calendar.week.mix.documentation": "{n} explainers",
  "calendar.week.mix.research.one": "1 research page",
  "calendar.week.mix.research": "{n} research pages",
  "calendar.week.mix.qa.one": "1 Q&A page",
  "calendar.week.mix.qa": "{n} Q&A pages",
  "calendar.week.mix.insights.one": "1 current insights page",
  "calendar.week.mix.insights": "{n} current insights pages",
  "calendar.week.mix.offering.one": "1 service or product page",
  "calendar.week.mix.offering": "{n} service or product pages",
  "calendar.week.mix.update.one": "1 update",
  "calendar.week.mix.update": "{n} updates",
  "calendar.week.mix.new.one": "1 new page",
  "calendar.week.mix.new": "{n} new pages",
  "calendar.card.live": "Live since {date} · Google reading {next}",
  "calendar.card.place": "Place {n}, up {k} since {date}",
  "calendar.card.place.now": "Place {n}",
  "calendar.card.linked": "Linked by {engine}",
  "calendar.card.goes-live": "Goes live {day}, {time}",
  "calendar.card.volume": "{n} a month",
  "calendar.card.rival.place": "{domain}, place {n}",
  "calendar.card.yours": "Yours: place {n}",
  "calendar.pane.planned.title": "Going after “{search}”",
  "calendar.pane.searched": "Searched",
  "calendar.why.volume": "Each month",
  "calendar.why.volume.value": "{count} searches",
  "calendar.why.answered-today-by": "Best competitor",
  "calendar.pane.yours": "Your page",
  "calendar.pane.planned.next": "Goes live on its own at {time} on {day}. We write it before then, and you can read and edit it once written.",
  "calendar.pane.planned.next.first": "Goes live on its own on {day}. We write it before then, and you can read and edit it once written.",
  "calendar.pane.planned.next.first.undated": "Goes live on its own once it’s written and you’ve had time to read it. You can stop it now, or edit it once it’s written.",
  "calendar.pane.why.heading": "Why We Chose It",
  "calendar.pane.search.heading": "The Search",
  "calendar.pane.ai": "AI answers",
  "calendar.pane.ai.value": "{engine}: {status}",
  "calendar.pane.research.heading": "What We’ve Read So Far",
  "calendar.pane.research.pages": "Top pages we could use",
  "calendar.pane.research.questions": "Questions people ask that these pages cover",
  "calendar.pane.research.figures": "Pages with figures on this topic",
  "calendar.pane.research.list.label": "Pages we read for “{search}”",
  "calendar.pane.research.queued": "We’re still reading Google’s top pages for this search. They’re read before the page is written.",
  "calendar.pane.research.short": "Google’s top pages for this search give us little to cite so far. We write it from what we find, and you can stop it once it’s written.",
  "calendar.pane.research.later": "The facts and sources it cites are chosen when it’s written. Each sentence’s source shows here then.",
  "calendar.pane.adds": "{n} lines here give a new price or number. We read top Google pages and pages of yours, and found none of them there.",
  "calendar.pane.adds.one": "1 line here gives a new price or number. We read top Google pages and pages of yours, and didn’t find it there.",
  "calendar.pane.written.next": "It goes live on its own at {time} on {day}. You can edit or stop it until then.",
  "calendar.pane.stopped.next": "Nothing goes live on {weekday}. Monday’s check picks the next 7.",
  "calendar.pane.writing": "Being written now, started {time}. It shows here to read when it’s done.",
  "calendar.pane.body.label": "{title}, the page",
  "calendar.card.check": "Weekly check: we see where you stand on Google and in AI answers. Then we pick the next {n} pages.",
  "calendar.card.after-check": "The weekly check on {day} may change this page.",
  "calendar.week.next": "Next Week",
  "calendar.chosen.title": "How this week’s pages were chosen",
  "calendar.chosen.body": "Every Monday we check where you stand on Google and in AI answers. Then we pick the {n} pages most likely to bring you buyers.",
  "calendar.chosen.stored": "Each reason is the one saved when the page was chosen.",
  "calendar.pane.body.unread": "We couldn’t load the page here. Read the Full Page to see it.",
  "calendar.sources.toggle": "Sources ({n})",
  "calendar.sources.heading": "Sources",
  "calendar.sources.filter.label": "Show sources from",
  "calendar.sources.filter.all": "All",
  "calendar.sources.filter.site": "Your site",
  "calendar.sources.filter.public": "Public sources",
  "calendar.sources.kind.site": "Your site",
  "calendar.sources.kind.public": "Public source · {title}",
  "calendar.sources.read": "Read {date}",
  "calendar.sources.published": "Published {month}",
  "calendar.sources.updated": "Updated {month}",
  "calendar.sources.undated": "No date found",
  "calendar.sources.used": "Used in {n} sentences on this page",
  "calendar.sources.used.one": "Used in 1 sentence on this page",
  "calendar.sources.kept": "Kept from the {date} version",
  "calendar.sources.many": "We read {k} facts on this page. The sentence uses one of them.",
  "calendar.sources.show-in-page": "Show in Page",
  "calendar.sources.mark.site": "Source {n}, your site",
  "calendar.sources.mark.public": "Source {n}, public page",
  "calendar.sources.foot.live": "The numbers show only here. Your live page keeps its links and its Sources list.",
  "calendar.sources.foot.written": "The numbers show only here. Your page keeps its links and its Sources list when it goes live.",
  "calendar.sources.old": "Written {date}, before ReachKit kept every source, so only one site fact was saved. Its other links are shown as links, with no number.",
  "calendar.sources.none": "No sentence on this page links a source.",
  "calendar.sources.unread": "We couldn’t match the sources on this page. Its links still work.",
  "calendar.sources.close": "Close",
  "calendar.card.sources": "{n} sources",
  "calendar.card.sources.one": "1 source",
}) satisfies CopyPartition;
