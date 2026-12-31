// Publishing's sentences.
import type { CopyPartition } from "../registry.ts";

export const PUBLISH_COPY = Object.freeze({

  // The page record's address labels.
  // **The pair is two keys and never one key with the tense interpolated into it.** "The address
  // this page is publicly readable at" and "the address this page was published at" are a
  // customer-visible distinction — the second is said of a page ReachKit has stopped serving, and
  // ReachKit never goes back to look. Which of the two a record earns is decided by the page's
  // **current state**, not by what ReachKit once did to it (`src/lib/publish/record/index.ts`).
  // The third is said **in place of** an address, for a page ReachKit never made live at its
  // destination: that arm of `RecordedAddress` carries no `url` field at all.
  "record.address.publiclyReadableAt": "Publicly readable at",
  "record.address.wasPublishedAt": "Was published at",
  "record.address.neverMadeLive": "This page hasn’t been made live, so it has no address yet.",

  // The record as a customer reads it: the block's heading, its three row labels, the seven
  // verification lines and the five unpublish outcomes.
  // **`pageNotFound` and `couldNotConfirm` are two keys and must stay two.** They are the same
  // quiet line to look at and have opposite consequences: one stops the page being shown as live
  // and retires it from weekly judgement, the other asserts nothing and leaves the page exactly as
  // it was.
  // **`due` states no moment.** "The check is due" is about now, and a date printed beside it would
  // read as an observation ReachKit has not made. The two `never` arms state none either: no check
  // will run, so there is nothing to date.
  "record.title": "Page Record",
  "record.label.address": "Address",
  "record.label.checked": "Checked",
  "record.label.taken-down": "Taken down",
  "record.verification.found": "found live",
  "record.verification.pageNotFound": "no page found at this address",
  "record.verification.couldNotConfirm": "check not confirmed",
  "record.verification.notYet": "first check at",
  "record.verification.due": "check due now",
  "record.verification.never.takenDownFirst": "taken down before its check",
  "record.verification.never.noLiveAddress": "not checked",
  "record.unpublished.removed": "removed from your hosted blog",

  // Below are the destination lines (§9): one written line per `HealthReason`, which is what a
  // broken destination says under the state word beside it. The state words themselves are
  // `settings.destination.health.*`.
  // **These are lines, not error messages.** §9 makes a broken destination a state the customer can
  // fix, so each says what is true of their pages and what fixes it. No vendor payload, status code
  // or credential fragment can reach one: the view these hang off carries only a state, a reason
  // token, a count and these keys.
  // What a short pack lacked, one phrase per handle; the draft's pack card lists them.
  // Why a page needs the customer, one sentence per cause that can be critical, from the page's own
  // record (`src/lib/publish/record/needs-you.ts`).
  "publish.needs-you.destination": "This page is written but couldn’t reach your site. It goes live once your site connects again.",
  "publish.needs-you.delivery": "We tried several times, but this page didn’t reach your site. Nothing is lost, so check your connection.",
  "publish.needs-you.live-edit": "Your change to this page breaks one of our checks. Open it to fix your words.",
  "publish.needs-you.unseen": "We wrote this page from what was typed on our website. Read it first: it waits until you put it live or edit it.",
  "publish.needs-you.unknown": "This page didn’t go live, and we have no reason on record. You can read it or stop it.",
  "publish.destination.line.never-connected": "Not connected yet. Your pages wait here, and you can read them.",
  "publish.destination.line.dns-unset": "We can’t see your line yet. Your pages wait, and nothing is lost.",
  "publish.destination.line.dns-elsewhere": "Your pages wait: your line points elsewhere, or Cloudflare’s proxy is on. Press Check Connection Now to see which.",
  // A hosted row's own: a once-live host not answering (SPEC §5), and a host never live the vendor refused or not yet secure.
  "publish.destination.line.broken": "Visitors can’t open your pages at {host}. Check the line you added is still there; we check again every hour.",
  "publish.destination.line.hosted-refused": "Your pages wait: your address needs one more step. Press Check Connection Now to see it.",
  "publish.destination.line.hosted-securing": "Your line is right. Pages wait until your address opens securely; we check every hour.",

  // §9, §12's `draft-ready` "one veto link": the four lines `GET /veto/{token}` can speak — one per
  // arm of the closed switch over what redeeming a stop link did, and no fifth.
  // `expired` covers two refusals on purpose. A token past its expiry and a token still good for a
  // page that has already left review are, to the person holding the link, the same fact: the
  // moment to stop this page has passed. What became of the page this screen does not know and,
  // holding no session, must not guess at.
  "publish.veto.ask.head": "Goes Live {when}",
  "publish.veto.ask.row.search": "Search",
  // After the search itself, which is set in the code face.
  "publish.veto.ask.row.volume": "· searched about {volume} times a month",
  "publish.veto.ask.action": "Stop This Page",
  // The choice not to act, then the way to the page.
  "publish.veto.ask.do-nothing": "Do nothing and it goes live on its own.",
  "publish.veto.ask.signin": "Sign In to Edit It",
  "publish.veto.done.head": "Stopped",
  // The key keeps the internal word, as the route `/veto/{token}` does.
  /** It goes to `/signin`: the reader is signed out by construction, and `src/middleware.ts` gates
   * `/app/calendar`. */
  "publish.veto.calendar": "Sign In to Open This Week",
  /** Other pages are unaffected, and the topic is dropped for good. */
  "publish.veto.stopped": "Your other pages are not affected. ReachKit won’t write this topic again.",
  /** The rest of the done arm's alert, after `publish.veto.done.head`'s "Stopped" — two keys because
   * the first word is bold, and one key would make the bold a matter of where a full stop happens
   * to fall. */
  "publish.veto.done.line": "This page won’t go live.",
  /** The pill on the stopped page in the accent half. */
  "publish.veto.panel.stopped": "Won’t go live",
  "publish.veto.alreadyUsed": "This link was already used. The page is stopped.",
  "publish.veto.expired": "The time to stop it from your mail has passed, so it may be live. Sign in to stop it from This week.",
  "publish.veto.unknown": "ReachKit can’t act on this link. Sign in to stop or edit a page.",
  // The heads of the arms where nothing was stopped; the line under each says why.
  "publish.veto.closed.head": "This Link Has Closed",
  "publish.veto.unknown.head": "We Can’t Use This Link",
  // The read failed, so nothing is known about the link or the page.
  "publish.veto.unread.head": "We Couldn’t Open This Link",
  "publish.veto.unread": "Something went wrong on our side. Try again in a moment, or sign in to stop it.",
  "publish.veto.used.head": "Already Stopped",
  // The stop that did not go through: never says Stopped.
  "publish.veto.failed.head": "Not Stopped Yet",
  "publish.veto.failed": "That didn’t go through. Press Stop This Page again, or sign in to stop it.",
  "publish.veto.failed.still": "Still goes live {when}, unless stopped.",
  // The ask arm: why the week chose the page, the window, and what Stop does.
  "publish.veto.why": "Why ReachKit chose it:",
  "publish.veto.timeline.sent": "Mail sent {at}",
  "publish.veto.consequence": "It won’t go live and the topic is dropped. Other pages are not affected.",
  // The Monday mail's link to a page planned but not written yet.
  "publish.veto.planned.title": "Planned for {day}",
  "publish.veto.planned.moved": "Moved from {day}.",
  "publish.veto.planned.waiting": "Waiting for the Monday check on {date}",
  "publish.veto.written": "This page is written now. Sign in to edit or stop it from This week.",

  // The three lines the **hosted page** carries. Every one is structure around the customer's own
  // data rather than the product speaking about itself; the brand, the category and the imprint
  // line are data, so none is a key. SPEC §5 puts no ReachKit text on a customer's page.
  "hosted.published": "published {date} · by {publisher}",
  // SPEC §7: the same line once the page has been refreshed. `{publisher}` is the byline — the
  // founder's name and line from setup, else the business's name — on both.
  "hosted.updated": "published {date} · updated {updated} · by {publisher}",
  // An offering page is the business's own, so its line states the dates and no byline.
  "hosted.dated": "Published {date}",
  "hosted.dated.updated": "Published {date} · Updated {updated}",
  // An address a live site no longer serves names whose site it is and the way back to its guides.
  "hosted.gone.heading": "This page is no longer available",
  "hosted.gone.line": "{publisher} has removed this guide.",
  "hosted.gone.index": "Browse all guides",
  // A sentence, drawn as a link to the page it names.
  "hosted.source": "Source: {source} · retrieved {date}.",
  // The customer's own footer line. A key rather than a bare "©" in the markup, so this surface has
  // no string outside the registry at all.
  "hosted.footer": "© {publisher}",
  // The footer's link to the site's feed.
  "hosted.footer.rss": "RSS",
  // The hosted index at `/`: every live page of the site, newest first, with a search. None names
  // ReachKit — the index is served on the customer's host exactly as a page is.
  // SPEC §7: the two labels the richer published blocks carry. They are the **body's**, not the
  // hosted chrome's: one serialiser draws them, so the review screen, the hosted page and the
  // copy-out all say the same two words in the same two places. Both are eyebrows over their block
  // rather than headings, so neither joins the page's heading outline.
  "body.answer.heading": "The short answer",
  // SPEC §7: the label over the `:::takeaways` box, an eyebrow like the one above.
  "body.takeaways.heading": "Key takeaways",
  // SPEC §7: the heading over the buyer questions code draws above the sources list. A heading, not
  // an eyebrow: the section is part of the page's outline.
  "body.faq.heading": "Questions buyers ask",
  // The name the table's own scrolling box carries. It is a **landmark label**, not a caption: a
  // box that scrolls has to be reachable from a keyboard (axe `scrollable-region-focusable`), and a
  // focusable region needs a name to be announced by. The second clause says why it is focusable:
  // columns past the edge.
  "body.table.label": "Table: scroll sideways to see every column",
  // The publisher is the customer, by name: these are their other guides
  // on their own domain, and the line says so rather than naming ReachKit.
  "body.guides.heading": "More guides from {publisher}",

  "hosted.index.heading": "Articles",
  "hosted.index.searchLabel": "Search the guides",
  "hosted.index.searchSubmit": "Search",
  "hosted.index.empty": "Nothing has been published here yet.",
  "hosted.index.noMatch": "No guide matches “{query}”.",

  // SPEC §7 — the hosted blog carries the customer's identity. Every line is structure around their
  // own name and pages, and none names ReachKit.
  "hosted.visit": "Visit {site}",
  "hosted.toc": "On this page",
  "hosted.readingTime": "{minutes} min read",
  "hosted.about": "About {publisher}",
  // The about card names the person a page is by, where it is by a person — linked to the main
  // site's page that names them, where it has one.
  "hosted.about.author": "Written by {author}",
  // The one place the adopted market stores that the business serves, never inferred: a business
  // with none says nothing.
  "hosted.about.serves": "Serves {place}.",
  // The business's own actions: its stored phone, and its main site's own book and quote pages.
  // None claims more than that the number or page exists. The headline asks in the adopted market's
  // own category and place, else names the business.
  "hosted.action.call": "Call {phone}",
  "hosted.action.book": "Book a visit",
  "hosted.action.book.demo": "Book a demo",
  "hosted.action.book.call": "Book a call",
  "hosted.action.book.online": "Book online",
  "hosted.action.quote": "Ask for a quote",
  "hosted.compact.heading": "Need {category}?",
  "hosted.compact.heading.place": "Need {category} in {place}?",
  "hosted.compact.heading.name": "Questions for {publisher}?",
  // SPEC §7: how the page was made, under its byline. The number is read off the page's own row,
  // never typed here; `.one` is the same line for a page with a single fact. `.sources` follows it,
  // as a link, where the body ends with its sources list. None names ReachKit.
  "hosted.made": "Written with AI from {facts} facts on {site}, checked before publishing.",
  "hosted.made.one": "Written with AI from one fact on {site}, checked before publishing.",
  "hosted.made.sources": "Sources are listed below.",
  // The breadcrumb's name as a landmark; its three parts are the
  // customer's name, `hosted.index.heading` and the page's own title.
  "hosted.breadcrumb": "Breadcrumb",
  // The index's description in a search result and in the feed, for a business with no line of its
  // own.
  "hosted.index.description": "Articles and guides from {publisher}.",
  "hosted.index.latest": "Latest guide",
  "hosted.index.read": "Read the guide",
  "hosted.index.pages": "Pages of guides",
  "hosted.index.newer": "Previous",
  "hosted.index.older": "Next",
  "hosted.index.page": "Page {page}",
  // Over the title: the count, then `added` in a `<time>` after a CSS dot.
  "hosted.index.count": "{count} guides",
  "hosted.index.count.one": "1 guide",
  "hosted.index.added": "last added {date}",
  // The index's H1 and its grid's heading; the head, breadcrumb and feed keep `hosted.index.heading`.
  "hosted.index.title": "Guides from {publisher}",
  "hosted.index.recent": "Recent guides",
  "hosted.index.earlier": "Earlier guides",
  "hosted.index.matches": "Guides matching “{query}”",
  "hosted.index.pageOf": "Page {page} of {pages}",
  // Every live guide one click from the index, A to Z.
  "hosted.index.browse": "Browse all {count} guides, A to Z",
  "hosted.index.letters": "Guides by first letter",
  "hosted.index.otherLetter": "#",

  // A changed fact: its Monday line and its stop. A `.one` key says one page where the other says {n}.
  "mail.weekly.fact.now": "On {page}, your site now says: “{new}”.",
  "mail.weekly.fact.competitor": "A competitor’s page, {page}, now says: “{new}”.",
  "mail.weekly.fact.gone": "On {page}, your site no longer mentions “{old}”.",
  "mail.weekly.fact.settings": "In Settings, you changed “{old}”.",
  "mail.weekly.fact.pending": "We’ll change {n} pages we wrote for you to match, on {day} from {time}.",
  "mail.weekly.fact.pending.one": "We’ll change one page we wrote for you to match, on {day} from {time}.",
  "mail.weekly.fact.paused": "We’ll change {n} pages we wrote for you to match once publishing is back on.",
  "mail.weekly.fact.paused.one": "We’ll change one page we wrote for you to match once publishing is back on.",
  "mail.weekly.fact.done": "We changed {n} pages we wrote for you to match.",
  "mail.weekly.fact.done.one": "We changed one page we wrote for you to match.",
  "mail.weekly.fact.example": "{title} · Before: “{before}” · After: “{after}”",
  "mail.weekly.fact.rival.done": "We corrected what {n} pages we wrote say about competitors. It didn’t pass our checks.",
  "mail.weekly.fact.rival.done.one": "We corrected what one page we wrote says about competitors. It didn’t pass our checks.",
  "mail.weekly.fact.rival.example": "{title} · Removed: “{before}”",
  "mail.weekly.fact.home": "your home page",
  "mail.weekly.fact.stop": "Stop This Change",
  "mail.weekly.fact.left.one": "One page you edited or stopped still has the old wording, so we left it.",
  "mail.weekly.fact.left.many": "{k} pages you edited or stopped still have the old wording, so we left them.",
  "mail.weekly.fact.left.item": "Edit · {search}",
  "mail.weekly.fact.left.more": "and {m} more",
  "publish.veto.fact.head": "{n} Pages Change {when}",
  "publish.veto.fact.head.one": "One Page Changes {when}",
  "publish.veto.fact.row.new": "Your site now says",
  "publish.veto.fact.row.new.competitor": "A competitor’s site now says",
  "publish.veto.fact.row.new.gone": "Your site no longer mentions",
  "publish.veto.fact.row.new.settings": "You changed in Settings",
  "publish.veto.fact.row.before": "Page says now",
  "publish.veto.fact.row.after": "Page will say",
  "publish.veto.fact.more": "and {m} more",
  "publish.veto.fact.action": "Stop This Change",
  "publish.veto.fact.consequence": "Stop: these {n} pages stay as they are. Your other pages are not affected.",
  "publish.veto.fact.consequence.one": "Stop: this page stays as it is. Your other pages are not affected.",
  "publish.veto.fact.done": "Your pages stay as they are. We won’t make this change again.",
  "publish.veto.fact.used": "This link was already used. The change is stopped.",
  "publish.veto.fact.dropped": "Your site changed again, so we left your pages as they are.",
  "publish.veto.fact.about": "This was about “{old}”.",
  "publish.veto.fact.closed": "These pages changed on {date}. Sign in to edit any of them.",
  "publish.veto.fact.failed": "That didn’t go through. Press Stop This Change again.",
}) satisfies CopyPartition;
