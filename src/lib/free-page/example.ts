// Invented states of the free first page, for the layout gate and the owner's eye. Never answered in production.
import { isProduction } from "@/lib/config/now";
import type { FirstPage, FirstPageStage } from "@/lib/first-page";
import type { FlowState } from "./state";

export const isExample = (asked: unknown): boolean => typeof asked === "string" && !isProduction();

export const EXAMPLE_DOMAIN = "harbourlanecafe.example";
const AT = "2026-12-28T10:04:00.000Z";
const QUESTION = "Where can I get a gluten-free breakfast in Leeds?";
const home = `https://${EXAMPLE_DOMAIN}`;

const CHATGPT = {
  askedAt: AT,
  question: QUESTION,
  text: "For a gluten-free breakfast in Leeds, people often go to **Canal Street Kitchen** and **The Copper Pan**.\n\n- Canal Street Kitchen serves breakfast every day.\n- The Copper Pan has a separate gluten-free menu.",
  names: ["Canal Street Kitchen", "The Copper Pan"],
  citedDomains: ["canalstreetkitchen.example"],
  namesBusiness: false,
};

const BODY = [
  "Harbour Lane Cafe in Leeds serves gluten-free breakfasts from £7.50, every day until 2 pm.",
  "## What can I order?",
  "The full gluten-free breakfast is £11. Porridge with fruit is £7.50, and both can be made vegan.",
  "## Do I need to book?",
  `No. Tables are kept for walk-ins, and groups of six or more can [book by phone](${home}/visit).`,
].join("\n\n");

const PAGE: FirstPage = {
  question: QUESTION,
  nextQuestions: ["Which cafe in Leeds is quiet enough to work in?", "Who caters for a small office breakfast in Leeds?"],
  chatgpt: CHATGPT,
  title: "Gluten-Free Breakfast in Leeds, Every Day Until 2 pm",
  description: "Gluten-free breakfasts from £7.50 at Harbour Lane Cafe in Leeds.",
  bodyMarkdown: BODY,
  facts: [
    { text: "Gluten-free breakfasts from £7.50", url: `${home}/menu` },
    { text: "Breakfast every day until 2 pm", url: `${home}/menu` },
    { text: "Groups of six or more can book by phone", url: `${home}/visit` },
  ],
  business: { name: "Harbour Lane Cafe", domain: EXAMPLE_DOMAIN, country: "GB", language: "en", town: "Leeds", category: "cafe", sells: ["breakfast"], competitors: [], tone: null },
  missing: { show: false, texts: [] },
  cents: 0,
  writtenAt: AT,
  draft: { title: "", body_md: "", meta: {}, grounded_fact: null, claim_check: null, rule_failures: [], hard_rules_passed: false },
};

const READ: FirstPageStage[] = [{ done: "read", pages: 14 }, { done: "question", question: QUESTION, pagesChecked: 14 }];
const base = { kind: "flow", leadId: "example", scanId: "example", domain: EXAMPLE_DOMAIN, email: "sam@harbourlanecafe.example", words: false } as const;

const STATES: Readonly<Record<string, FlowState>> = {
  "example-flow-reading": { ...base, standing: { kind: "writing", stages: [{ at: "reading", pages: 6 }], startedAt: AT } },
  "example-flow-writing": { ...base, standing: { kind: "writing", stages: [...READ, { done: "asked", chatgpt: CHATGPT }], startedAt: AT } },
  "example-flow-writing-words": { ...base, words: true, standing: { kind: "writing", stages: [{ done: "read", pages: 1 }, { done: "question", question: "Who caters for a small office breakfast in Leeds?", pagesChecked: 0 }], startedAt: AT } },
  "example-flow-page": { ...base, standing: { kind: "page", page: PAGE, words: false } },
  "example-flow-sent": { ...base, email: null, endsAt: new Date("2027-01-27T10:04:00.000Z"), standing: { kind: "page", page: PAGE, words: false } },
  "example-flow-ask": { ...base, standing: { kind: "ask", because: "site_unreadable" } },
  "example-flow-ask-language": { ...base, standing: { kind: "ask", because: "other_language" } },
  "example-flow-ask-more": { ...base, standing: { kind: "ask", because: "no_question" } },
  "example-flow-kept": { ...base, standing: { kind: "kept", notBefore: AT }, day: "2027-01-05" },
  "example-flow-failed": { ...base, words: true, standing: { kind: "failed", reason: "no_question" } },
  "example-flow-stopped": { ...base, standing: { kind: "failed", reason: "stopped_by_check" } },
  "example-flow-setup": { kind: "setup", domain: EXAMPLE_DOMAIN, first: true },
  "example-flow-setup-press": { kind: "setup", domain: EXAMPLE_DOMAIN, first: false },
  "example-flow-taken": { kind: "taken", domain: EXAMPLE_DOMAIN },
};

export const exampleState = (id: string): FlowState | null => (isExample(id) ? (STATES[id] ?? null) : null);
