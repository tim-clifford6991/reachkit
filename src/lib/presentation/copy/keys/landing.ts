// The landing above How it works: the hero's offer and count, the live demo
// and the walkthrough, then How it works, the plan and the articles (boards PubLanding and PubLandingPhone, version 37).
import type { CopyPartition } from "../registry.ts";

export const LANDING_COPY = Object.freeze({
  /** The why badge over the hero's title, and the title's catch words: substrings of `landing.headline`, split by `|`. */
  "landing.hero.why": "Buyers Ask ChatGPT Who to Choose",
  "landing.headline.mark": "Found|Mentioned",
  /** Every other public head's catch words, each a substring of its title key (DESIGN *Catch words*). */
  "how.headline.mark": "Gets You Found",
  "pricing.title.mark": "Everything Included",
  "about.title.mark": "ReachKit",
  "compare.title.mark": "ReachKit",
  "tools.title.mark": "Free",
  "gallery.heading.mark": "in the Open",
  /** The two lines under the field, one tick each. */
  "landing.hero.offer.free": "Free report. Free first page.",
  "landing.hero.offer.quick": "No account. Under a minute.",
  /** The count of sites scanned, drawn only from a stored count of 100 or more. */
  "landing.hero.proof.scanned": "{count}+ sites scanned",
  "landing.hero.proof.scanned.line": "with the free scan",
  /** The logo band's label, drawn from 8 sites with a logo: what the logos are, never customers. */
  "landing.proof.label": "{count}+ Sites Scanned",
  "landing.proof.pause": "Pause the logos",
  "landing.proof.play": "Play the logos",
  /** The label over the six kinds of business: a list label, not a heading. */
  "landing.hero.kinds.label": "Works for any business with a website",
  /** The walkthrough band, drawn only once the video file exists. */
  "landing.walkthrough.eyebrow": "Walkthrough",
  "landing.walkthrough.heading": "See ReachKit in 2 Minutes",
  /** How it works: step 1's report header, step 2's days, step 3's Monday email (v36). */
  "landing.glance.more": "+{more} more",
  "landing.glance.free": "Free report",
  "landing.inside.autopilot": "Autopilot on",
  /** The hero's live demo: the frame's name, the link under it, and the phone's one button to it. */
  "landing.demo.frame.title": "Live Demo: ReachKit’s own account",
  "landing.demo.open": "Open the Live Demo full size",
  "landing.demo.open.phone": "Open the Live Demo",
  "landing.inside.research": "Research",
  "landing.inside.new": "New page",
  "landing.inside.done": "Done",
  "landing.inside.tomorrow": "Tomorrow",
  "landing.mail.title": "The Monday email",
  "landing.mail.live": "pages live",
  "landing.mail.planned": "planned this week",
  "landing.mail.row": "{day} · New page · live today, {time}",
  /** *What {price} a month gets you*: each card a title and one line, then the price band; its terms are the wording `landing.trust` shipped. */
  "landing.plan.pages": "Up to {weekPages} Pages a Week",
  "landing.plan.pages.line": "New or updated, and live on your own site.",
  "landing.plan.facts": "Facts From Your Site",
  "landing.plan.facts.line": "Every fact linked to its source. Up to {checks} checks before a page goes live.",
  "landing.plan.mail": "An Email Every Monday",
  "landing.plan.mail.line": "What went live and what’s next. In week 1, one for each page too.",
  "landing.plan.rivals": "Up to {rivals} Competitors",
  "landing.plan.rivals.line": "Watched every week.",
  "landing.plan.site": "Site Checks",
  "landing.plan.site.line": "Your whole site checked for problems, with the fix for each.",
  "landing.plan.tracking": "Google and ChatGPT Tracking",
  "landing.plan.tracking.line": "Where your pages sit in Google, and which ones Google’s AI and ChatGPT link to.",
  "landing.plan.control": "Edit or Stop Any Page",
  "landing.plan.control.line": "Each page waits {hours} hours before it goes live. Edit it, stop it, or do nothing.",
  "landing.plan.one": "One Plan, Everything in It",
  "landing.plan.terms": "Cancel any time.",
  /** The article band under the questions: one line under its heading, and each card's way in. */
  "landing.articles.sub": "ReachKit wrote and published each article, the same way it works for you.",
  "landing.articles.read": "Read",
  // The short Learn close (canvas v36): the price, its lead in bold.
  "library.close.price.lead": "{price} a month.",
  "library.close.price.rest": "One plan. Cancel any time.",
  /** The road every page takes, and the answers How it works adds. */
  "landing.road.heading": "Every Page Takes the Same Road",
  "landing.road.1": "Written",
  "landing.road.1.line": "From your site, your answers and linked sources.",
  "landing.road.2": "Checked",
  "landing.road.2.line": "Up to {checks} checks before it goes live.",
  "landing.road.3": "Yours to Stop",
  "landing.road.3.line": "Edit it, stop it, or do nothing.",
  "landing.road.4": "Live",
  "landing.road.4.line": "On your own web address. We tell Google.",
  "landing.road.foot": "A page that fails on facts, honesty, spam or repeats never goes live.",
  "landing.faq.apps.q": "Which AI apps does it cover?",
  "landing.faq.apps.a": "Every AI app can read your pages. We track Google’s AI and ChatGPT every week.",
  "landing.faq.true.q": "Will it make things up about my business?",
  "landing.faq.true.short": "No. Facts about you come only from your site and from you.",
}) satisfies CopyPartition;
