// The comparisons with services that also write and publish pages for the customer. Every fact about
// another company was read on its own public pages on the day in `checked`.
import { LADDER_SLOTS } from "@/lib/account/offer/launch";
import type { Comparison } from "../types";
import { FREE_FIRST, PRODUCT as P } from "../product";

/** A week's most pages over an average month, to stand beside a monthly plan. */
const MONTH_PAGES = Math.round((Number(P.weekPages) * 365) / 12 / 7);

export const SERVICES: readonly Comparison[] = [
  {
    slug: "outrank",
    name: "Outrank",
    group: "service",
    title: "ReachKit vs Outrank",
    description:
      "Outrank and ReachKit both write and publish pages for you. Compare price, where pages go live, links, AI checks and refunds.",
    summary: "Outrank publishes articles and builds links. It checks ChatGPT for an extra fee. ReachKit publishes pages and checks AI weekly.",
    intro:
      `Outrank and ReachKit both choose topics, write pages and put them live for you. Outrank also builds links from other websites, and publishes inside the site you have. ReachKit writes up to ${P.weekPages} new pages a week. Every week, it checks whether AI mentions you.${FREE_FIRST}`,
    theirs: {
      heading: "What Outrank Does Well",
      paragraphs: [
        "Outrank finds what people search for, writes articles and publishes them on your website. Its plan covers 30 articles a month.",
        "It also gets you links from other customers’ articles. In return, your articles carry links to theirs, and you can switch this off.",
        "It rewrites articles that are slipping on Google, once you connect Google’s free Search Console. About two weeks later, it compares their clicks with before.",
        "Anyone can also check for free whether ChatGPT, Perplexity, Gemini and Claude mention them.",
        "The articles are yours. They stay on your website if you cancel.",
      ],
    },
    does: ["choose", "facts", "write", "live", "results"],
    rows: [
      { label: "Price", get reachkit() {
        return `${P.price} a month, tax included`;
      }, them: "$99 a month or $999 a year, on 29 December 2026" },
      { label: "New pages", reachkit: `Up to ${P.weekPages} a week, about ${MONTH_PAGES} a month`, them: "30 a month, more for an extra fee" },
      { label: "Where pages go live", reachkit: "A new address under your own domain", them: "Your own site, such as WordPress or Shopify, or its free blog" },
      { label: "You can read a page first", reachkit: true, them: true },
      { label: "Checks before a page goes live", reachkit: "Yes, figures, sources and quotes", them: "Yes, statistics, links and dates" },
      { label: "Checks whether AI mentions you", reachkit: `Yes, ${P.engines}, every week`, them: "Partly: ChatGPT, three times a week, for $199 a month extra" },
      { label: "Links from other websites", reachkit: false, them: true },
      { label: "Updates pages already live", reachkit: "Partly: corrects your facts when they change", them: "Yes, rewrites ones slipping on Google" },
      { label: "Languages", reachkit: "English and German", them: "More than 150" },
      { label: "Full refund", reachkit: `Within ${LADDER_SLOTS.guaranteeDays} days of the first payment`, them: "Within 7 days of the first payment" },
      { label: "Free to start", reachkit: "Yes, one free page, no card", them: "Yes, a 3-day trial, card needed" },
    ],
    pickThem: [
      "You want articles inside your own WordPress, Shopify or Webflow site.",
      "You want links from other websites built for you.",
      "You want more than one new article a day.",
      "Your buyers read a language other than English or German.",
      "You want articles to stay on your site after you cancel.",
    ],
    pickUs: [
      "You want to see one page about your business first, with no card.",
      "You want a weekly check of whether AI mentions you, included in the price.",
      `You want ${LADDER_SLOTS.guaranteeDays} days to change your mind.`,
    ],
    checked: "2026-12-29",
    sources: [
      { label: "Outrank pricing", href: "https://www.outrank.so/pricing" },
      { label: "Outrank questions and answers", href: "https://www.outrank.so/faq" },
      { label: "Outrank free AI check", href: "https://www.outrank.so/ai-visibility-checker" },
      { label: "Outrank article improvements", href: "https://www.outrank.so/docs/improvements" },
      { label: "Outrank terms of use", href: "https://www.outrank.so/terms-of-use" },
    ],
  },
];
