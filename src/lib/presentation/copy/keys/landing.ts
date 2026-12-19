// The landing's own words (board PubLanding): the hero's offer and count, the live demo, the walkthrough, and the
// heads of its eight jobs, whose words are in `jobs.ts`.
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
  "landing.hero.or": "or",
  /** The two lines under Start, one tick each. */
  "landing.hero.offer.free": "Free report. Free first page.",
  "landing.hero.offer.quick": "No account. Under a minute.",
  /** The count of sites scanned, drawn only from a stored count of 100 or more. */
  "landing.hero.proof.scanned": "{count}+ sites scanned",
  "landing.hero.proof.scanned.line": "with the free scan",
  /** The logo band's label, drawn from 8 sites with a logo: what the logos are, never customers. */
  "landing.proof.label": "{count}+ Sites Scanned",
  "landing.proof.pause": "Pause the logos",
  "landing.proof.play": "Play the logos",
  /** The walkthrough band, drawn only once the video file exists. */
  "landing.walkthrough.eyebrow": "Walkthrough",
  "landing.walkthrough.heading": "See ReachKit in 2 Minutes",
  /** The score ask's eyebrow. */
  "landing.glance.free": "Free report",
  /** The hero's live demo: the frame's name, the link under it, and the phone's one button to it. */
  "landing.demo.frame.title": "Live Demo: ReachKit’s own account",
  "landing.demo.open": "Open the Live Demo full size",
  "landing.demo.open.phone": "Open the Live Demo",
  "landing.plan.terms": "Cancel any time.",
  // The short Learn close (canvas v36): the price, its lead in bold.
  "library.close.price.lead": "{price} a month.",
  "library.close.price.rest": "One plan. Cancel any time.",
  "landing.jobs.eyebrow": "How we work",
  "landing.jobs.heading": "Eight Jobs. We Do Every One",
  "landing.jobs.lead": "Pick a question to see how we handle it.",
  "landing.jobs.band": "Eight Jobs. None of Them Yours",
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
  "landing.road.foot": "A page that fails on facts, honesty or spam never goes live.",
  "landing.faq.apps.q": "Which AI apps does it cover?",
  "landing.faq.apps.a": "Every AI app can read your pages. We track Google’s AI and ChatGPT every week.",
  "landing.faq.true.q": "Will it make things up about my business?",
  "landing.faq.true.short": "No. Facts about you come only from your site and from you.",
}) satisfies CopyPartition;
