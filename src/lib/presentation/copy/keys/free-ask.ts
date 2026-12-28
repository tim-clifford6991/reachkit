// What the website says instead of the free scan once the free page is open; `free-page/turn.ts` pairs each with the sentence it replaces.
import type { CopyPartition } from "../registry.ts";

export const FREE_ASK_COPY = Object.freeze({
  "turn.hero.free": "Your first page, written for you. Free.",
  "turn.hero.quick": "No account. Next, we ask where to send it.",
  "turn.banner": "Your First Page Is Free.",
  "turn.first": "Not sure yet? Get your first page free.",
  "turn.bonus.video": "Your First Results on Video",
  "turn.bonus.video.line": "In {videoHours} hours after setup.",
  "turn.trial": "Yes. We write your first page free, with no account.",
  "turn.removed": "The site’s owner asked us to remove this report. To bring it back, write to {address}.",
  "turn.start": "Ready now? Start today.",
  "turn.free": "Free before you pay: your first page.",
  "turn.signin": "No account yet? Get your first page free.",
  "turn.gone": "Get your first page free. We write it for your website.",
  "turn.gallery.heading": "No report matches that yet.",
  "turn.gallery.body": "We can write a free page for it instead.",
  "turn.tools.name": "Your First Page",
  "turn.scans.once": "One report, from one day",
  "turn.scans.score": "A score that stays as it was",
  "turn.scanned": "on Google and in AI answers",
  "turn.report.stale": "Scanned {date}. We’ve changed how we scan since.",
  "turn.report.country": "Searched in {country}, in {language}, because your site is in {readLanguage}.",
  "turn.report.none": "No Report for This Website",

  "turn.terms.service": "ReachKit writes one free page for a business, using what its website says, and shows it at a private link. It also measures how easily buyers find a website on Google and in AI answers.",
  "turn.terms.free": "The free page costs nothing and asks for no account, only an email address to send it to.",
  "turn.terms.use": "You may use your free page on your own website, whether or not you subscribe. It is written with AI, so check it before you publish it.",
  "legal.terms.live.body": "Your free page can go live within an hour of connecting your website, 15 minutes after connecting at the earliest.",
  "legal.privacy.scan.turn.body": "The website address you submit, which we store at once, also if you stop before giving an email address, and the page we write from it with the facts, the question and the AI answer it used. Your free page is only at its private link. We do not list it, and search engines are told not to index it. Anyone who asks for a free page for the same website gets the same page, unless it was written from what you told us. For a report made before we offered free pages, the website address and the report we built from it:",
  "turn.privacy.email": "We receive it when you ask for a free page. We store it with the website you gave us, the date, and the page or link you came from. We send you the page, then short notes and offers about it: usually after 1, 3 and 7 days, then at most once a week, until you subscribe or stop them. If you open a checkout and do not pay, we email you about that, at most once a day. Every one of those mails carries a working opt-out link.",
  "turn.privacy.marketing": "we send no marketing beyond the notes and offers described above and one mail",
  "legal.privacy.kept.turn.body": "If you ask for a free page, we delete your email address, your website, what you told us and the page 12 months later. If you gave no email address, we delete the website after 30 days. A page that someone else also asked for, or that a customer's website uses, stays for them, without your email address. If you subscribe, we may keep them for as long as your account exists.",
  "turn.privacy.note": "Then at most one a week, plus a mail if a checkout isn’t finished. They stop when you subscribe or opt out, by the link in each.",
  "legal.privacy.browser.body": "While you use the free page, your browser keeps your email address and your page’s private key until you close it.",
  /** The day the terms and the privacy notice change. */
  "turn.legal.updated": "28 Dec 2026",
} as const satisfies CopyPartition);
