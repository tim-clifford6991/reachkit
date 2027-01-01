// BUILD §4.4 — the sentences the cross-cutting laws are made of, which no single surface
// owns: stopped work, the next publish, generated pages, unmeasured values and
// the `shell.*` words the app shell speaks on every app screen.
//
// `unmeasured.dash` is the reason no dash literal appears anywhere in
// `src/lib/presentation/`. The other two `unmeasured.*` lines declare one
// `what: "text"` slot, the subject that could not be measured, which
// `renderMeasured` (`src/lib/presentation/measured.ts`) supplies.
import type { CopyPartition } from "../registry.ts";

export const LAWS_COPY = Object.freeze({
  "stopped.work.line": "We stopped our own work today, so no page was written. Your market didn’t change.",
  "stopped.work.needs-nothing": "Nothing is needed from you. We start again on our own.",
  "stopped.work.resumes-on": "We expect to start again on {date}.",
  "stopped.work.no-time-promised": "We can’t say yet when we’ll resume.",
  "next-publish.stopped": "We stopped our own work, so no page goes live yet. Nothing is needed from you.",
  "next-publish.scheduled": "Next page goes live {at}",
  // The hosted address is not connected yet, so no page can go live.
  "next-publish.address-waiting": "No page goes live until your website is connected.",
  // A homepage we keep is ours to put live, so nothing is asked.
  "next-publish.homepage-waiting": "We’re setting up your website. Your pages go live after that.",
  // `docs/DESIGN.md`'s one sentence for a paused site, on every screen and in every mail.
  "next-publish.paused": "Publishing is paused. Nothing goes live until you turn it on in Settings › Pages.",
  "next-publish.destination-broken": "The address your pages go live at isn’t working, so no page goes live.",
  "next-publish.unread": "We couldn’t check when pages go live just now. Nothing is needed from you.",
  // One page waits on its own text.
  "next-publish.checks": "This page goes live once its text passes every check.",
  // The site has an invoice outstanding, so publishing waits on payment; opens with Billing's own words.
  "next-publish.unpaid": "Your last payment didn’t go through, so no page goes live. Pay in Settings › Account and pages resume.",
  // The paid term has ended, so publishing waits; "access has ended" is the hosting-end mail's word, and no fix is promised.
  "next-publish.ended": "Your access has ended, so no page goes live.",
  // The next page has no moment yet, so the line names its day and how far it got; its title is drawn on its own line.
  "next-publish.writing": "Next page, {on}. Being written.",
  "next-publish.ready": "Next page, {on}. Ready.",
  "next-publish.topic": "Next page planned for {on}",
  "next-publish.monday-check": "The Monday check on {on} plans the next pages.",
  // The label that rides with a written page's body wherever it is shown; it declares no slot, so a passed title is ignored.
  "generated.page.written": "Written by ReachKit",
  // A written page the customer has saved an edit to credits them.
  "generated.page.edited": "Written by ReachKit · edited by you",
  // The free report's free-page card (`BUILD.md` §4.1 module 5) renders a
  // proposed page's title, which is model text and therefore reaches the
  // screen only through `renderGenerated`, which resolves this key for the
  // label that must ride with it.
  "generated.page.proposed": "proposed by ReachKit · not yet written",
  "generated.page.offered": "free · written by ReachKit when you ask · {pageTitle}",
  "unmeasured.undeterminable": "We couldn’t check {what} this time.",
  "unmeasured.not-attempted": "We didn’t check {what}, because the check stopped early.",
  "unmeasured.not-yet": "We couldn’t check this yet.",
  "unmeasured.dash": "—",
  // The label over the nav rows; the uppercase is the eyebrow role's, not the string's.
  "shell.workspace": "Workspace",
  "shell.nav.overview": "Overview",
  // The page's one name to a customer; its route stays `/app/calendar`.
  "shell.nav.week": "This Week",
  "shell.nav.business": "Your Business",
  // The phone bar has a quarter of the screen for it; its accessible name is the whole one.
  "shell.nav.business.short": "Business",
  "shell.nav.settings": "Settings",
  /** SPEC §4 — the side panel that "collapses to an icon rail". The checkbox
   *  that holds that choice is the one control keyboard and screen readers
   *  reach, so it carries the panel's name; the two icon-only labels that
   *  drive it carry the state each one moves to, as their tooltips. */
  "shell.panel.label": "Side panel",
  "shell.panel.collapse": "Collapse the side panel",
  "shell.panel.open": "Open the side panel",
  /** The name of the frame every `/app` screen is drawn inside — the top
   *  bar, the content well and the side panel together — so the one control
   *  that opens and collapses that panel stands inside a landmark that says
   *  what it belongs to rather than in no region at all (axe's `region`). */
  "shell.frame.label": "Workspace",
  /** SPEC §4 — the side panel's card for the page in review: its title, and
   *  until when it can be edited or stopped. It asks for nothing: the page
   *  publishes on its own. The time is the shell's own formatted date-time in
   *  the customer's zone (`format.ts`), never a composed "tomorrow". */
  "shell.waiting.head": "Next Page",
  "shell.waiting.goes-live": "Goes live on its own {when}. Edit or stop it until then.",
  /** SPEC §4 — the side panel's two shortcuts. Each is drawn only where it
   *  can act, so the blog link is absent until a blog is live. */
  "shell.shortcut.blog": "Open Your Pages",
  "shell.shortcut.help": "Help",
  "shell.publishing.mode.autopilot": "Autopilot",
  // What the mode is doing, under the mode's own word.
  "shell.publishing.state.autopilot": "Publishing on",
  // Before the first weekly pass, what the mode is doing is waiting on the
  // deep pass. The state sentence only: the *next* line beside it is
  // `nextPublishStatement`'s, whose causes are a closed union.
  "shell.publishing.state.week-zero": "First page after your first check",
  /** Overview and Calendar while the onboarding pass and the first draft run
   *  in the background, the founder already in the app. */
  // One heading, then the answer: the card it heads says how far along the
  // pass is, and `overview.first-day.mail` says what happens when it ends.
  "shell.onboarding.first-page": "Your first page is being written.",
  "shell.onboarding.completed": "Completed",
  "shell.onboarding.completed-line": "Your first page is written and checked.",
  "shell.onboarding.next-line": "Your free page is already on your website, so it stays there. We wrote and checked the next one.",
  "shell.onboarding.next-unwritten-line": "Your free page is already on your website. We’re still writing the next one.",
  "shell.onboarding.unwritten": "Your first page isn’t written yet.",
  "shell.onboarding.unwritten-line": "It’s taking longer than a day. We keep trying, and it shows here when it’s written.",
  "shell.onboarding.close": "Close these steps for good",
  /** SPEC §4 — the first day after setup, and the three states a named pass
   *  step can be in. */
  "shell.pass-step.done": "done",
  "shell.pass-step.now": "now",
  "shell.pass-step.next": "next",
  /** The side panel's one status line for a pass: when its step began, and
   *  how it ended. */
  "shell.pass.remeasure-head": "Checking your market again",
  "shell.pass.ended.done": "Check finished at {time}. Your screens show what it found.",
  "shell.pass.ended.degraded": "Check finished at {time}. Some parts couldn’t be read this time; the next check fills them in.",
  "shell.pass.ended.failed": "The check failed at {time}, on our side. The next check, on {due}, fills in the rest.",
  "shell.pass.ended.site-unreadable": "We couldn’t read your site at {time}. Check that it’s online, then check again in Settings.",
  "shell.pass.ended.time-ceiling": "The check ran out of time at {time}. The next check, on {due}, fills in the rest.",
  "shell.pass.ended.spend-ceiling": "The check stopped early at {time}, on our side. The next check fills in the rest.",
  "shell.domain.measured-weeks": "Week {weeks} · checked {on}",
  "shell.domain.not-measured": "not checked yet · first on {due}",
  // Before the first weekly pass, the onboarding pass is what the line names: running, or the day it checked.
  "shell.domain.checking": "checking now",
  "shell.domain.checked": "checked {on} · next on {due}",
}) satisfies CopyPartition;
