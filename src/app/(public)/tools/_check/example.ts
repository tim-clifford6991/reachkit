// What each tool draws before anyone types an address: the example's service page,
// read as the tools read a page. Nothing here is fetched or measured.
import { EXAMPLES } from "../../_how/specimen";
import type { Readable } from "./facts";
import type { Faq } from "./faq";
import type { Said } from "./says";
import type { Listed } from "./stops";
import type { PageTags } from "./tags";

const { business: BUSINESS, site: SITE, place: EXAMPLE_CITY } = EXAMPLES.plumber;

const PAGE_URL = `https://${SITE}/water-heater-repair`;
const TITLE = `Water heater repair in ${EXAMPLE_CITY}, same day | ${BUSINESS}`;
const SHARED = `Tank and tankless water heater repair across ${EXAMPLE_CITY}.`;

/** The page as the meta tag preview reads it: no share picture and no X card. */
export const EXAMPLE_META: PageTags = {
  url: PAGE_URL,
  title: TITLE,
  description: `${SHARED} Upfront prices, licensed plumbers, same-day visits Monday to Saturday.`,
  h1: [`Water heater repair in ${EXAMPLE_CITY}`],
  canonical: PAGE_URL,
  noindex: false,
  schemaTypes: ["Plumber", "LocalBusiness"],
  share: {
    "og:title": `Water heater repair in ${EXAMPLE_CITY}, same day`,
    "og:description": SHARED,
    "og:site_name": BUSINESS,
  },
  phoneViewport: true,
  images: 9,
  imagesWithoutAlt: 2,
  lang: "en-US",
};

/** The page as the on-page check reads it: no text under the link, two images undescribed. */
export const EXAMPLE_ON_PAGE: PageTags = {
  ...EXAMPLE_META,
  description: "",
  share: { ...EXAMPLE_META.share, "og:image": `https://${SITE}/card.png` },
};

/** A home page nothing keeps off Google, which is what most visitors will see of their own. */
export const EXAMPLE_LISTED: Listed = { url: `https://${SITE}/`, closed: false, stops: [], words: 412, rulesUnread: false, noSitemap: false };

/** The example plumber's questions: three its pages answer, two they leave open. */
export const EXAMPLE_FAQ: Faq = {
  url: `https://${SITE}/`,
  state: "written",
  pages: 4,
  items: [
    { question: "Can you come the same day?", answer: { words: "Same-day visits Monday to Saturday.", url: PAGE_URL } },
    { question: "Do you repair tankless water heaters?", answer: { words: SHARED, url: PAGE_URL } },
    { question: "Will I know the price before you start?", answer: { words: "You get the full price in writing before any work starts.", url: `https://${SITE}/prices` } },
    { question: "Do you charge for a visit if I don’t go ahead?", answer: null },
    { question: "How long is your work guaranteed?", answer: null },
  ],
};

/** An invented cafe ChatGPT knows, with one source of its own. */
export const EXAMPLE_SAID: Said = {
  business: "Harbour Lane Cafe",
  town: "Leeds",
  askedOn: "2026-12-28",
  text: "Harbour Lane Cafe is a small cafe in Leeds that serves breakfast, coffee and homemade cakes.\n\nIt looks like a good choice for a relaxed breakfast, and it has gluten-free options. I found few recent reviews, so check its opening hours before you go.",
  sources: [EXAMPLES.cafe.site],
  known: true,
};

const SOFTWARE_URL = "https://yourdomain.com/";
/** An invented booking tool: it names its prices, and has no opening hours to name. */
export const EXAMPLE_READABLE: Readable = {
  url: SOFTWARE_URL,
  state: "open",
  shut: null,
  readers: [
    { ai: "claude", shut: null },
    { ai: "perplexity", shut: null },
    { ai: "google", shut: null },
    { ai: "copilot", shut: null },
  ],
  found: [
    { fact: "sells", words: "Booking software for small clinics: patients pick a time, you get the calendar.", url: SOFTWARE_URL },
    { fact: "where", words: "500 Congress Ave, Austin, TX 78701", url: `${SOFTWARE_URL}contact` },
    { fact: "contact", words: "hello@yourdomain.com", url: `${SOFTWARE_URL}contact` },
    { fact: "prices", words: "Starter: $29 per month", url: `${SOFTWARE_URL}pricing` },
  ],
  pages: 3,
  text: "Booking software for small clinics\nPatients pick a time, you get the calendar.\nWorks with the calendar you already use.\nStart a free trial",
};
