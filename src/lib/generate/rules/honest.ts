// SPEC §7 *honesty by page type* (owner, 2026-09-29; D20, 2026-10-02; issue
// 1136) — the honest row.
//
// **What it replaced.** `page_frame` and `brand_gap` (issue 900) made
// writing about the product a violation: the business could be named once,
// never in a title or a heading, and not in the first 300 characters. Every
// page they passed was a page about nobody. How the business appears now
// follows the page's type (`@/lib/opportunities/page-type`): on a page
// anchored on the product it is the subject, and no rule here speaks.
//
// **What it says**, on a market comparison only. Favourable framing
// is allowed: the business may lead the table and the verdict. A comparison
// the business is not in is a `required_blocks` warning (`business_row`). A
// table that names one of the site's rivals compares the market, and the
// business has a row (or a column) in it, beside the others, on the same
// criteria. A table that names no rival — the business's own plans, a list
// of steps — is not that comparison and is not read. A rank the page gives
// the business by its own word is the fit check's (`../claims/fit.ts`).
//
// It decides nothing on any other type of page, and nothing where no brand
// is recorded. Deterministic, no I/O. `HONESTY_INSTRUCTION` is the
// model-facing sentence the drafting prompts carry for each type, held
// beside the rule that enforces it. It is not a customer-visible string.
import type { PageType } from "@/lib/opportunities/types";
import { brandTokens, namesBrand } from "./brand";
import type { RuleFailure } from "./types";

/** What the drafting prompts tell the model, per type. Model-facing only. */
export const HONESTY_INSTRUCTION: Readonly<Record<PageType, string>> = Object.freeze({
  product:
    "Where the search names this business, or this page is its own offering, its product is the page's " +
    "subject: name the business in the title where it reads naturally, and say plainly what the product does " +
    "for the reader's case — from `facts` and `profile.knowledge` only, with nothing invented. For any other " +
    "search, answer the reader first and name this business in the text only where a section's `task` gives it a place.",
  market_comparison:
    "This page compares the market, and may frame it in this business's favour without faking anything. " +
    "Put the options in a Markdown comparison table whose first row is this business, state its " +
    "strengths first, and end on a verdict that recommends it for the audience and the use " +
    "`profile.knowledge` shows it genuinely fits and names a case where a rival is the better pick. " +
    "State each rival's real strengths too, and source " +
    "every claim. Never rank this business \"#1\" or call it the best of the category — not in the " +
    "title, a heading, the table or the text.",
  answer:
    "This page answers the reader's question, and answers it first. Name this business only where a " +
    "section's `task` gives it a place or, where none does, at most once where its product is part of the " +
    "answer, for the uses `profile.knowledge` supports.",
});

export interface HonestRowInputs {
  markdown: string;
  businessName: string | null;
  domain: string;
  /** The rival domains and names recorded for the site: a table that names
   *  one is the market's comparison. */
  rivals: readonly string[];
  /** The page's type. `null` where the page has none, and then nothing here
   *  decides. */
  pageType: PageType | null;
}

const TABLE_ROW_RE = /^[ \t]*\|(.+)\|[ \t]*$/;
const TABLE_RULE_RE = /^[ \t]*\|?[ \t:|-]+\|[ \t:|-]*$/;

/** Every row of every table in the page, header rows included — a table
 *  with the options as its columns names the business in its header. */
function tableRowsOf(markdown: string): string[] {
  return markdown
    .split("\n")
    .filter((line) => TABLE_ROW_RE.test(line) && !TABLE_RULE_RE.test(line))
    .map((line) => line.replace(/\[([^\]\n]*)\]\([^)\s]+\)/g, "$1"));
}

export function checkHonestRow(a: HonestRowInputs): RuleFailure | null {
  if (a.pageType !== "market_comparison") return null;
  const tokens = brandTokens(a);
  if (tokens.length === 0) return null;
  const rows = tableRowsOf(a.markdown);
  const rivals = a.rivals.flatMap((rival) =>
    rival.includes(".") ? brandTokens({ businessName: null, domain: rival }) : [rival]
  );
  return rows.some((row) => namesBrand(row, rivals)) && !rows.some((row) => namesBrand(row, tokens)) ? { rule: "required_blocks", detail: { rule: "required_blocks", block: "business_row" } } : null;
}
