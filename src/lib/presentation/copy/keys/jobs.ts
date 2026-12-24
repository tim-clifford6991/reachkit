// The eight jobs in four chapters, as How it works tells them in full and the landing in short. A figure is always a slot (`_how/facts.ts`).
import type { CopyPartition } from "../registry.ts";

export const JOBS_COPY = Object.freeze({
  "chapter.eyebrow": "Step {n}",
  "chapter.1.name": "We Learn Your Business",
  "chapter.1.line": "Everything starts from your own site.",
  "chapter.2.name": "We See Who Buyers Find",
  "chapter.3.name": "We Write and Publish",
  "chapter.3.line": "Planned on Monday. Checked, then live on your own web address.",
  "chapter.4.name": "We Keep It Current",

  "job.know.link": "See How We Learn Your Business",
  "job.know.q": "“How would you know my business?”",
  "job.know.1": "We read up to {pages} pages of your site.",
  "job.know.2": "Remove any fact that isn’t right.",
  "job.know.3": "We read how your site sounds, so pages come out in your voice. You can change it.",

  "job.competitors.link": "See Who Buyers Choose Instead",
  "job.competitors.q": "“How do you know who my competitors are?”",
  "job.competitors.1": "We look at who buyers find on Google and in AI answers.",
  "job.competitors.2": "We name up to {rivals} real competitors, each with its reason.",
  "job.competitors.3": "We update the list every month.",

  "job.searches.link": "See How We Pick",
  "job.searches.q": "“Which searches matter for me?”",
  "job.searches.1": "Up to {searches} buyer searches, checked on Google every week.",
  "job.searches.2": "A search unrelated to your business is dropped, however big it is.",
  "job.searches.3": "We also read up to {shownSearches} searches your site already shows up for.",
  "job.searches.4": "We never need your Google login.",
  "job.searches.foot": "Fit to your business comes first. Size comes second.",

  "job.ai.link": "See What We Ask AI",
  "job.ai.q": "“How do I get into AI answers?”",
  "job.ai.1": "Up to {prompts} buyer questions, asked of Google’s AI and ChatGPT every week.",
  "job.ai.2": "Then we write the pages. Every AI app can read them.",
  "job.ai.3": "That includes ChatGPT, Claude, Gemini, Perplexity, Grok and Copilot.",
  "job.ai.4": "Pages are built to open with the short answer.",

  "job.plan.link": "See a Week’s Plan",
  "job.plan.q": "“What will you write about?”",
  "job.plan.1": "We start from what your buyers search and ask.",
  "job.plan.2": "We add questions a competitor answers and you don’t, rising searches and market news.",
  "job.plan.foot": "Up to {weekPages} new pages a week. {spares} more wait in reserve.",

  "job.true.link": "See a Page and Its Sources",
  "job.true.q": "“Will it make things up?”",
  "job.true.1": "Every number is traced to its source.",
  "job.true.2": "If it fails on facts, honesty or spam, it never goes live.",
  "job.true.3": "Pages use facts from your site, your answers and linked public sources.",
  "job.true.4": "Add words to your Never say list, and no new page uses them.",

  "job.live.link": "See How Pages Go Live",
  "job.live.q": "“Do I lose control of my site?”",
  "job.live.1": "Stop a live page whenever you want.",
  "job.live.2": "Pages carry your name, not ours.",
  "job.live.3": "Pages usually wait {hours} hours before going live, so you can edit or stop them.",
  "job.live.4": "Set the wait from {minDays} to {maxDays} days, and the time pages go live.",
  "job.live.foot": "We tell Google about each page.",

  "job.current.link": "See How Pages Stay Current",
  "job.current.q": "“What if my prices change?”",
  "job.current.1": "Change a price on your site, and we change our pages to match.",
  "job.current.2": "A page you edited keeps your words.",
  "job.current.3": "We also check which of your pages Google’s AI and ChatGPT link to.",
}) satisfies CopyPartition;
