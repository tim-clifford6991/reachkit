// SPEC §7 *honesty by page type* — the honest row.
//
// How the business appears now follows
// the page's type (`@/lib/opportunities/page-type`): on a page anchored on the product it is the
// subject, and no rule here speaks.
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
// is recorded. Deterministic, no I/O.
import type { PageType } from "@/lib/opportunities/types";
import { namesBrand } from "./brand";
import type { RuleFailure } from "./types";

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
  const rows = tableRowsOf(a.markdown);
  const rivals = a.rivals.map((domain) => ({ businessName: null, domain }));
  return rows.some((row) => rivals.some((rival) => namesBrand(row, rival))) && !rows.some((row) => namesBrand(row, a)) ? { rule: "required_blocks", detail: { rule: "required_blocks", block: "business_row" } } : null;
}
