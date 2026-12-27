// A stand-in with invented data, so the screens can be built beside the writing. The same call is the real one later.
// `website` steers it: an address holding "unreadable", "covered", "stopped" or "tomorrow" ends the way that word says.
import type { ChatGptAnswer, FirstPage, FirstPageBusiness, FirstPageFailure, FirstPageInput, FirstPageResult } from "./types";

export type { ChatGptAnswer, FirstPage, FirstPageBusiness, FirstPageFailure, FirstPageInput, FirstPageResult, FirstPageSaved, FirstPageStage } from "./types";

const STEP_MS = 3000;
const wait = () => new Promise((resolve) => setTimeout(resolve, STEP_MS));
const failed = (reason: FirstPageFailure["reason"], why: string, retry: FirstPageFailure["retry"], cents: number): FirstPageFailure => ({ kind: "failed", reason, why, retry, cents });

const QUESTION = "Who can bake a gluten-free wedding cake near Otterby?";
const NEXT = ["Where can I buy fresh rolls in Otterby before seven in the morning?", "Which bakery near Otterby delivers bread to a small café?"];

function example(domain: string): { business: FirstPageBusiness; chatgpt: ChatGptAnswer; page: Omit<FirstPage, "business" | "chatgpt"> } {
  const home = `https://${domain}/`;
  const title = "Gluten-Free Wedding Cakes from Our Otterby Bakery";
  const description = "Brambling Bakery makes gluten-free wedding cakes in Otterby, from £180 for two tiers. Tastings are on Thursdays: call 01632 960123 to book yours.";
  const facts = [
    { text: "Two-tier gluten-free wedding cakes from £180", url: `${home}cakes` },
    { text: "Tastings every Thursday from 2pm to 5pm", url: `${home}cakes` },
    { text: "We deliver within 15 miles of Otterby", url: home },
  ];
  const bodyMarkdown = [
    ":::answer", "Brambling Bakery in Otterby bakes gluten-free wedding cakes, from £180 for two tiers.", ":::", "",
    ":::takeaways", `- Tastings are every Thursday from 2pm to 5pm, on [our cakes page](${home}cakes).`, `- We deliver within 15 miles of Otterby ([delivery](${home})).`, ":::", "",
    "## What gluten-free cakes can we order?", "", "Two-tier cakes start at £180. Choose lemon, vanilla or chocolate sponge.", "",
    "## How do we book a tasting?", "", "Call 01632 960123 and pick a Thursday between 2pm and 5pm.", "",
    `[Call 01632 960123 to book a tasting.](${home}contact)`,
  ].join("\n");
  return {
    business: { name: "Brambling Bakery", domain, country: "GB", language: "en", town: "Otterby", category: "bakery", sells: ["wedding cakes", "bread and rolls", "wholesale bread"], competitors: [], tone: "Warm and plain, speaking as we." },
    chatgpt: { askedAt: new Date().toISOString(), question: QUESTION, text: "For a gluten-free wedding cake near Otterby, I would start with **Tansy & Rye** and **The Cake Loft**.", names: ["Tansy & Rye", "The Cake Loft"], citedDomains: ["tansyandrye.example"], namesBusiness: false },
    page: {
      question: QUESTION, nextQuestions: NEXT, title, description, bodyMarkdown, facts, missing: { show: false, texts: ["How long before the wedding to order"] }, cents: 16.4, writtenAt: new Date().toISOString(),
      draft: { title, body_md: bodyMarkdown, meta: { description, contentType: "offering", faq: [] }, grounded_fact: null, claim_check: null, rule_failures: [], hard_rules_passed: true },
    },
  };
}

/** One website, its best open question and one finished page for it. Safe to call again with what it saved. */
export async function firstPage(a: FirstPageInput): Promise<FirstPageResult> {
  const { business, chatgpt, page } = example(a.website.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
  const has = (part: string) => a.saved?.[part] === true;
  if (a.website.includes("unreadable") && a.sentence === undefined) return failed("site_unreadable", "The home page did not load.", "no", 0);
  const pages = a.sentence === undefined ? 12 : 0;
  for (let read = 4; !has("read") && read <= pages; read += 4) {
    await wait();
    await a.onStage({ at: "reading", pages: read });
  }
  await a.onStage({ done: "read", pages });
  await a.save({ ...a.saved, version: 1, read: true });
  if (a.upTo === "read") return { kind: "read", pages };
  if (a.website.includes("tomorrow")) return failed("day_budget_used", "The day's free budget is used.", "tomorrow", 0);
  if (!has("question")) await wait();
  if (a.website.includes("covered")) return failed("no_question", "Every question this site has facts for is answered by one of its pages.", "no", 5.2);
  await a.onStage({ done: "question", question: QUESTION, pagesChecked: pages });
  await a.save({ ...a.saved, version: 1, read: true, question: true });
  if (a.upTo === "question") return { kind: "question", question: QUESTION, nextQuestions: NEXT, business, cents: 5.2 };
  await wait();
  await a.onStage({ done: "asked", chatgpt });
  await wait();
  await a.onStage({ done: "written" });
  await wait();
  if (a.website.includes("stopped")) return failed("stopped_by_check", "The page states a price its site does not.", "no", 27.9);
  await a.onStage({ done: "checked" });
  return { kind: "page", page: { ...page, business, chatgpt } };
}
