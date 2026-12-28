// BUILD §4.6 — the draft view's sentences.
//
// The values customer-facing here that are *not* keys are values, not
// voice: the source URL, the date it was read, the matched entry's own
// text and the body itself. §2.3 covers them (mono), the registry does not.
import type { CopyPartition } from "../registry.ts";

export const DRAFT_COPY = Object.freeze({
  // §4.6's three controls, over the declared publishing interface.
  "draft.action.edit": "Edit This Page",
  // SPEC §7: screens and mail say *Stop this page*; the key, the command, the
  // column and the route are all `veto`. In full here: this control stands on
  // the page it acts on.
  "draft.action.veto": "Stop This Page",
  "draft.action.put-live": "Put This Page Live",

  // SPEC §7, "every action answers": the two writes this screen offers say
  // what became of the page. Approve has two sentences and not one with an
  // optional slot: a page whose moment the screen does not hold is told the
  // truth about that rather than a blank where a time should be.
  "draft.answer.veto": "Stopped. This page won’t go live.",
  "draft.answer.put-live": "Done. This page now goes live on its own.",
  "draft.answer.refused": "That didn’t work, so the page is unchanged. Try again.",

  // §9's copy-out, "always shown": its two controls and the chip that says
  // whose the words are. The controls name only the format they produce; the
  // card head above them says what the two buttons do.
  /* ── The page as it publishes (SPEC §7) ─────────────
     "The review screen shows the whole page exactly as readers and search
     engines receive it, in the customer's own page frame, with beside it:
     why this page; how it appears in search results; *written from your
     business* … what gets published … the checks."

     The rest are the row labels those four need to stand up.

     The frame itself needs **no key of its own**: it draws the page's own title, the customer's own
     name and their own address, and no hosted byline — `PublishedPageView` says why a review screen
     holds no publication date to print. */
  // What the profile items are, as against the quoted passages above them.
  // They carry no address because their source is the customer: they
  // confirmed every one on Settings › Your business.
  // A page written before the source was recorded beside the passage. The
  // sentence is still what the page stands on, so it is listed and said to be
  // unsourced rather than dropped.
  // SPEC §7: the context pack, readable under *Written from your business* —
  // one fold, and a label for each group inside it. The business facts already
  // list above the fold, so it holds the rest of what the writer was handed.
  // SPEC §7: each fact's age, beside the fact — how long ago the page it stands
  // on was read.
  // SPEC §7: what the page says that neither the top results for its search nor
  // the customer's own pages say.
  "draft.adds.lead": "Each line gives a new price or number. We read top Google pages and pages of yours, and didn’t find it there.",
  // Links on this page (SPEC §7).
  "draft.links.lead": "Links to your service pages and to your other live pages.",
  "draft.links.site": "Your site",
  "draft.links.articles": "Your pages",
  "draft.links.sources": "Sources",
  "draft.links.why.buy": "Where a reader acts on this page: your pricing or product page.",
  "draft.links.why.main": "One of your site’s main pages.",
  "draft.links.why.cluster": "An earlier page of yours on the same subject.",
  "draft.links.why.known": "A page you already have on a close topic.",
  "draft.links.why.newer": "A related page of yours. We updated this page to link it.",
  "draft.links.why.fact": "A fact on this page was read there.",
  "draft.links.why.source": "Linked for a figure or claim on this page.",
  "draft.links.why.written": "Linked in the text.",
  "draft.links.live": "Live",
  "draft.links.unchecked": "Could not be checked",
  "draft.links.pending": "Checked when the page goes live",
  "draft.links.removed": "Removed when the page went live",
  "draft.links.removed.site": "The address was gone, so the link was taken off. The sentence stayed.",
  "draft.links.removed.source": "The source was gone, so the claim it backed was taken out.",
  "draft.links.why.topic": "Its title or address shares “{words}” with this page’s topic.",

  // The two copy-out buttons' group name: they sit at the foot of the
  // Decide panel without a heading of their own.
  "draft.copy.title": "Copy it out",
  "draft.copy.markdown": "Markdown",
  "draft.copy.html": "HTML",
  "draft.copy.done": "Copied.",
  "draft.copy.failed": "Nothing was copied. Your browser didn’t allow it, so select the text and copy it.",

  // §4.6's two editor panes.
  "draft.editor.tab.markdown": "Markdown",
  "draft.editor.tab.preview": "Preview",

  // The four claim-check outcomes, stated in every case, including the empty
  // list. Each is a badge's word.
  "draft.claim.passed": "Claims checked",
  "draft.claim.failed": "Claim check failed",
  "draft.claim.outstanding": "Checking claims",
  "draft.claim.nothing-to-check": "No Never say list",
  // The entry itself renders beside this sentence as a value, so the customer
  // is told which entry held the draft.
  "draft.claim.matched": "This page matches “{entry}” on your Never say list. It waits until the text changes.",

  // §4.6's grounded-fact block, its heading and — where the customer has
  // edited — the note that keeps the generated-content label from claiming
  // their words. Its rows carry the day panel's labels, so the two screens
  // word one fact once.
  // A Fix page has no market target: no search, no volume, no band. Its own
  // arm, rather than a block of blanks.
  "draft.target.fix": "This page fixes something on your site, so it has no search to win.",
  // Where the opportunity behind this draft is no longer readable — it was
  // purged, or the draft was written before the row carried its target.

  "draft.grounded.title": "Fact from your site",
  "draft.authorship.edited": "edited by you since {at}",

  // The back link, the unsaved indicator, and the one written line an unknown
  // draft id resolves to.
  "draft.back": "Back to This Week",
  "draft.unsaved": "Not saved. Your text is kept here; check your connection, then make any change to save it.",
  "draft.unsaved.too-long": "Not saved: this text is too long for one page. Shorten it and it saves again.",
  "draft.unsaved.closed": "Not saved: this page can’t be edited any more. Your text is kept here, so copy it before you leave.",
  "draft.unsaved.version": "Not saved: another version of this page is already waiting. Your text is kept here, so copy it before you leave.",
  "draft.not-found": "This page isn’t here. It may have been stopped or replaced.",

  // The provenance line, under the title: roughly how long the page is.
  // When it was written is the day's timeline's, so it is not said twice.
  "draft.words": "About {words} words",

  // The right-hand rail: the two labels above its two blocks. The controls
  // under "Decide" are `draft.action.*` above; the rows under "Checks" are
  // `draft.checks.*` below.
  "draft.decide.title": "This page",
  "draft.checks.title": "Checks",

  // The rail's go-live line: an absolute time in the site's zone, and no clock.
  "draft.decide.goes-live": "Goes live",

  // SPEC §7: the Checks list, every hard rule
  // in plain words, in three groups. Every number is a slot.
  "draft.checks.count.fixed": "{n} fixed automatically",
  "draft.checks.status.skipped": "Not needed for this page",
  "draft.checks.status.failed": "Not passed",
  "draft.checks.status.warned": "Could be better. This alone doesn’t stop the page.",
  "draft.checks.rule.grounding": "States a fact read from your own site",
  "draft.checks.rule.traceable-numerals": "Every number traces to a source",
  "draft.checks.rule.rival-source": "Every figure about a competitor links to its source",
  "draft.checks.rule.no-unsourced-testimonial": "No review or quote without a source",
  "draft.checks.rule.do-not-claim": "Nothing on your Never say list",
  "draft.checks.rule.fit-claim": "No claim that your business does something it does not",
  "draft.checks.rule.honest-row": "Your business is in the comparison",
  "draft.checks.rule.rival-claim": "Every claim about a competitor links to its source",
  "draft.checks.rule.rival-negative": "Nothing a competitor lacks unless a source says so",
  "draft.checks.rule.no-hidden-text": "No hidden text",
  "draft.checks.rule.no-machine-address": "No instructions aimed at AI",
  "draft.checks.rule.unsafe-markup": "No hidden text or instructions aimed at AI",
  // A title's specific detail is tried for and never stops a page (SPEC §7): this row names what it stops on.
  "draft.checks.rule.title": "Title fits, and the heading matches",
  "draft.checks.rule.first-block-answers": "Answers its own question in the first lines",
  "draft.checks.rule.required-blocks": "Every section this kind of page needs is there",
  "draft.checks.rule.cites-market": "Links the outside sources it is built from",
  "draft.checks.rule.distinct-headings": "Each heading asks a different question",
  "draft.checks.rule.no-demo-text": "No menu or sample text from your site",
  "draft.checks.rule.standalone-lead": "Each section starts with a sentence that makes sense on its own",
  "draft.checks.rule.plain-prose": "Reads like a person wrote it: no stock phrases, few dashes, varied sentences",

  // The edit arm. The back link, the two state badges the read view's claim
  // badge cannot say (`draft.claim.outstanding` is the third), the two save
  // lines that are not `draft.unsaved`, the footnote under the two panes, and
  // the two controls that leave the editor.
  "draft.edit.back": "Back to the Page",
  "draft.edit.state.edited": "edited · checked again on save",
  "draft.edit.state.unsaved": "unsaved",
  "draft.edit.saving": "saving…",
  "draft.edit.saved": "Saved {at}",
  // One literal, not a concatenation: `registry.test.ts` reads every value
  // back out of this source verbatim, and `"a" + "b"` is not a string it
  // can find there.
  "draft.edit.footnote": "Saves as you type. Every save is checked again, and the page waits until it passes.",
  // The founder edits the title and the meta description beside the body, and
  // is told when a saved edit breaks a page rule.
  "draft.edit.title-label": "Title",
  "draft.edit.title-kept": "A page always needs a title. Left empty, this goes back to the last one saved.",
  "draft.edit.description-label": "Description in search results",
  // The page's buyer questions, one pair of fields each, under the text as the page draws them.
  "draft.edit.faq-note": "Your page shows these under the text. Empty a question or its answer to leave both out.",
  "draft.edit.faq-question": "Question {n}",
  "draft.edit.faq-answer": "Answer {n}",
  // Follows `draft.edit.rules-held` where the sentence the page quotes from the customer's site is gone from it.
  "draft.edit.source-gone": "“{sentence}” is no longer on your site. Change that sentence or take it out.",
  "draft.edit.rules-held": "This edit breaks a page rule, so the page won’t go live until it passes.",
  // A page the rules stopped, fixed by the founder, enters review on a passing save.
  "draft.edit.entered-review": "Your edit passes every rule. This page now goes live on its own, on schedule.",
  "draft.edit.done": "Done Editing",
  "draft.edit.discard": "Discard Changes",

  // ── the editor (SPEC §7) ─────────────────────────────────────────────────

  // The pane the live page stands in, and the two frames it is drawn in.
  "draft.editor.preview.lead": "As your readers will see it · updates as you type",
  "draft.editor.frame.desktop": "Desktop",
  "draft.editor.frame.phone": "Phone",
  /** The third pane on a phone: §7's "search-result description" as a
   *  reader meets it in a result. */
  "draft.editor.tab.search": "Search result",

  // The formatting bar. Seven controls, seven words — each the name of the
  // Markdown it writes, because a founder who can read the pane beside it
  // can read these.
  "draft.editor.format.title": "Formatting",
  "draft.editor.format.heading": "Heading",
  "draft.editor.format.bold": "Bold",
  "draft.editor.format.italic": "Italic",
  "draft.editor.format.link": "Link",
  "draft.editor.format.list": "List",
  "draft.editor.format.quote": "Quote",
  "draft.editor.format.table": "Table",
  /** The placeholder text each control writes when there is no selection to
   *  wrap. A word, so the founder can see where the cursor landed. */
  "draft.editor.format.placeholder.heading": "Heading",
  "draft.editor.format.placeholder.text": "text",
  "draft.editor.format.placeholder.label": "label",

  // The length count beside the description. The count is a count: a bar that
  // turned red at 160 would be this screen inventing a rule §8 does not run.
  "draft.editor.description-count": "{n} characters",

  // What the rules say, live. `draft.edit.rules-held` (above) is the one that
  // speaks for a *saved* break.
  "draft.editor.rules-ok": "All your rules hold. Every save is checked again.",

  // One sentence per rule the editor can decide as the founder types — the
  // thirteen `marks.ts` runs. Each says what the page may not do and what
  // follows, in the second person, because the founder is the one who will
  // change it. None of them names the model or the rule's handle.
  "draft.editor.break.do-not-claim": "“{entry}” is on your Never say list. Your change is saved, but the page waits until you change this sentence.",
  "draft.editor.break.rival-source": "This competitor figure has no source link. Add a source, or take the number out.",
  "draft.editor.break.no-unsourced-testimonial": "This reads like a customer review with no source. Add a source or remove it.",
  "draft.editor.break.no-hidden-text": "Some text here is hidden from readers. Every word must be visible to visitors.",
  "draft.editor.break.no-machine-address": "This text speaks to an AI assistant. Rewrite it for your reader.",
  "draft.editor.break.traceable-numerals": "This number isn’t on your site and has no source link. Add a source or take it out.",
  "draft.editor.break.first-block-answers": "Start the page with a short, plain answer to its question. Use a paragraph, not a list or heading.",
  // The sources list a page ends with (SPEC §7, *Two pools of facts*): its
  // heading, and what follows each linked page title. Written into the page's
  // own body, so a reader of the published page meets them.
  "body.sources.heading": "Sources",
  "body.sources.read": "read on {date}",
  "body.sources.published": "published {month}",
  "body.sources.updated": "updated {month}",
  "body.sources.undated": "no date found",
  // The lead over the site's pages a body did not reach, listed at the end of its own section.
  "body.related.lead": "See also",
  // The comparison table code lays out on a listicle (SPEC §7): the header over
  // the options, the two criteria, and the header of the one column a table has
  // where an option's own page does not state every criterion. Written into the
  // page's own body.
  "body.table.option": "Option",
  "body.table.pricing": "Pricing",
  "body.table.does": "What it does",
  "body.table.criterion": "Compared on",
  // What a cell says of a point we hold nothing for on that option, never that its pages lack it, and of one the business does not publish.
  "body.table.unread": "We didn’t find this",
  "body.table.ask": "Ask us",
  // Sums worked out from the prices in the table.
  "body.table.per": "Price per {unit}",
  "body.table.year": "Cost for 12 months",
  // The line under that table (SPEC §7): the day the options' pages were read.
  "body.table.checked": "Prices last checked {date}.",
  // SPEC §7: the pricing cell of a rival whose own page says its price is
  // agreed, not published, and the line under a table whose prices are in more
  // than one currency.
  "body.table.custom": "Custom pricing",
  // The same where the page names the one plan priced on request.
  "body.table.customPlan": "{plan}, price on request",
  // A price cell's period, after the amount as its page writes it.
  "body.table.monthly": "{price} a month",
  "body.table.yearly": "{price} a year",
  // A price its page gives as the lowest it starts at.
  "body.table.from": "from {price}",
  "body.table.currencies": "Prices are shown in the currency each vendor publishes; none is converted.",
  // SPEC §7: what the site's own scan's AI answers named or linked, closing the section of the table above.
  "body.answers.lead":
    "On {date} we put {questions} questions that buyers in our market ask to {engines}, and read {answers} answers. None of these questions names our business or a company compared on this page.",
  "body.answers.named.heading": "Which options did AI name?",
  "body.answers.named": "The table counts the answers that named each option or linked to its website.",
  "body.answers.linked.heading": "Which options did AI link to?",
  "body.answers.linked": "The table counts the answers that linked to each option's website.",
  "body.answers.header": "AI answers",
  "body.answers.count": "{count} of {answers}",
  "body.answers.note": "This is our own measurement: a small sample from one scan, so the counts can differ next time.",
  "body.answers.absent": "We have no figure from that scan for an option missing from this table.",
  // SPEC §7: the row of the product an alternatives page lists alternatives to.
  // It is compared against and is not counted.
  "body.table.baseline": "{name} (for comparison)",
  // The report's measurements, stated as facts a page may quote (SPEC §7). Each
  // is composed from stored figures only and is sourced to the report's own
  // address.
  "fact.report.score": "ReachKit measured {domain} on {date} and gave it a Visibility Score of {score} out of 100.",
  "fact.report.answers": "On {date}, AI answers mentioned {domain} for {count} of the {total} buyer searches they answered in ReachKit's measurement.",
  "fact.report.rival": "On {date}, AI answers linked to {rival} for {count} of the {total} buyer searches they answered in ReachKit's measurement of {domain}.",
  "fact.report.method": "ReachKit's measurement of {domain} on {date} read Google's first page and the answers of {engines}; it does not measure Perplexity.",

  // ── SPEC §4: why this topic, the topics set aside, and the two sources a
  // page is written from.
  "draft.why.title": "Why This Page",

  // A live page's own screen, and its Stop: one press, the topic dropped for
  // good, Put it back for 7 days on a hosted page.
  "draft.live.since": "Live since {date}",
  "draft.live.new-tab": "(opens in a new tab)",
  "draft.live.week": "This Week in Google",
  "draft.live.place": "place for {search}",
  "draft.live.places": "{n} places",
  "draft.live.places.one": "one place",
  "draft.live.up": "Up {places} since {date}.",
  "draft.live.up.near": "Up {places} since {date}, {gap} from the first page.",
  "draft.live.down": "Down {places} since {date}.",
  "draft.live.same": "The same place as on {date}.",
  "draft.live.visits.record": "Visits, last 28 days: {n} (Google {a} · AI apps {b} · other sites {c})",
  "draft.live.visits.record.since": "Visits since {date}: {n} (Google {a} · AI apps {b} · other sites {c})",
  "draft.live.visits.unread": "We couldn’t load this page’s visits. Counting goes on, and they show when you reload.",
  "draft.live.clicks": "Clicked through to you: {c}",
  "draft.live.band": "shaded band: Google’s first page",
  "draft.live.chart": "Its place on Google, week by week",
  "draft.ladder.google": "On Google",
  "draft.ladder.ai": "In AI answers",
  "draft.ladder.live": "Live",
  "draft.ladder.found": "Found by Google",
  "draft.ladder.read": "Read by AI",
  "draft.ladder.linked": "Linked by AI",
  "draft.ladder.places": "place {from} → {to}",
  "draft.live.first-page": "First page",
  "draft.ladder.unmeasured": "not checked yet",
  "draft.ladder.not-yet": "not yet",
  "draft.next.title": "Next:",
  "draft.next.working": "it’s working, and that shapes next week’s topics.",
  "draft.next.climbing": "it’s still climbing. We check it again every Monday.",
  "draft.next.not_moving": "it has stopped gaining, and that steers what we write next.",
  "draft.next.too_early": "our last check didn’t find it on Google’s first two pages for its own search. It’s too early to tell, so we check again every Monday.",
  "draft.next.unmeasured": "we check it on Google every Monday. We ask AI about your pages in turn.",
  "draft.live.stop-note.hosted": "Stop takes this page off your site and drops its topic. You can put it back for {putBackDays} days.",
  "draft.live.pause-lead": "To pause every page:",
  "draft.live.pause-link": "Settings › Pages",
  "draft.stop.done": "Stopped. This page is off your site.",
  "draft.stop.refused": "That didn’t work, so the page is still live. Try again.",
  "draft.stopped.badge": "Stopped",
  "draft.stopped.line": "Your other pages are not affected.",
  "draft.action.put-back": "Put It Back Live",
  "draft.put-back.until": "You can put it back until {date}.",
  "draft.put-back.done": "It’s back on your site.",
  "draft.put-back.refused": "That didn’t work, so the page is still off your site. Try again.",
  "draft.put-back.claimed": "This page stays off your site: “{entry}” is on your Never say list. To put it back, remove that in Settings › Your Business.",
  // The draft screen.
  "draft.preview.caption": "Preview on your site",
  "draft.search-result.caption": "Google can choose other words.",
  "draft.checks.more": "and {n} more",
  "draft.checks.decided": "A page that fails a check on facts, honesty or spam doesn’t go live. The other checks show where a page could be better.",
  "draft.rail.today": "Today, {time}",
  "draft.rail.day": "{day}, {time}",
  "draft.tabs.label": "About this page",
  "draft.tab.page": "Page",
  "draft.tab.search": "In Search",
  "draft.tab.sources": "Sources",
  "draft.tab.adds": "What It Adds",
  "draft.tab.links": "Links",
  "draft.tab.doing": "How It’s Doing",
  "draft.why.fit.answer": "Fit: what you sell is the answer to this search",
  "draft.why.fit.helps": "Fit: what you sell helps with this search",
  "draft.search.query": "The search",
  "draft.search.volume": "Searched a month",
  "draft.search.rival": "Who answers it today",
  "draft.day.title": "This page’s day",
  "draft.day.written": "Written and checked",
  "draft.day.emailed": "Emailed to you",
  "draft.day.live": "Goes live on your site",
  "draft.day.reading": "First reading in Google and AI",
}) satisfies CopyPartition;
