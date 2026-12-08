// BUILD §2.5 — a lead's free page at its own link, `/first-page/{leadId}`, and the mail that sends them there (Selling copy on the issue).
// New mail keys live here because `mail.ts` is over its line cap.
import type { CopyPartition } from "../registry.ts";

export const FIRST_PAGE_COPY = Object.freeze({
  "first-page.meta.title": "{domain} · Your free page · ReachKit",
  "first-page.title": "Your First Page Is Written",
  "first-page.lead": "Buyers search this, and no page on your site answers it. This one does.",
  "first-page.chip.search": "Answers “{search}”",
  "first-page.chip.beats": "Buyers find {competitor} today",
  "first-page.copy": "Copy the Page",
  "first-page.copy.done": "Copied. Start now and we put it live, plus up to {weekPages} more a week.",
  "first-page.copy.failed": "Your browser didn’t allow the copy. Select the page’s text and copy it instead.",
  "first-page.not-live": "Not live yet",
  "first-page.caption": "Written with AI from your own site. Only you have this link.",
  "first-page.list.here": "This Page",
  "first-page.writing.title": "We’re Writing Your Page",
  "first-page.writing.line": "It takes a few minutes. We email you the moment it’s written.",
  "first-page.failed.title": "Your Pages Start When You Do",
  "first-page.report": "Open Your Report",
  "first-page.notes.heading": "Where Each Part Came From",
  "first-page.note.search": "“{search}”, {volume} searches a month. From your scan.",
  "first-page.note.more": "and {n} more pages",
  "first-page.note.more.one": "and 1 more page",
  "first-page.note.none": "Written from what buyers search, not from one of your pages.",
  "first-page.paid.yours.title": "You’re In. Your Pages Are Next",
  "first-page.paid.yours.dated": "Planned for {day}: a new page on “{search}”, researched and checked first.",
  "first-page.paid.yours.line": "We research and check every page before it goes live.",
  "first-page.paid.live.title": "Your Page Is Live",
  "first-page.paid.live.line": "Your page on “{search}” is on your site now, researched and checked.",
  "first-page.overview": "Open Your Overview",

  "mail.firstPage.lead": "We wrote this page for {domain} from your own site. Start, and we put it live.",
  "mail.firstPage.caption": "The first lines, written by AI from your site.",
  "mail.firstPage.button": "Read My Page",
  "mail.firstPage.first_of_n.one": "It’s the one page we found for your site.",
}) satisfies CopyPartition;
