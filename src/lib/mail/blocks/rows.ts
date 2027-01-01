// BUILD §12 — the rows a block states, built once so the HTML body and its text twin cannot state different facts.
// Every sentence goes through `copy()` and every number through `formatStat`; no markup here.
import { copy } from "@/lib/presentation/copy";
import { formatStat } from "./format";
import { keptStatRows } from "./omit";
import type { MailBlock } from "./types";

/** One `list` row. */
export interface RenderedRow {
  left?: string;
  lead?: string;
  href?: string;
  detail?: readonly string[];
  links?: readonly { label: string; href: string }[];
  pill?: string;
}

/** The rows of a kept `list` block. `unmeasured` was dropped by `omit.ts`, so it is refused, not defaulted. */
export function rowsOf(block: Extract<MailBlock, { block: "list" }>): readonly RenderedRow[] {
  if (block.items.kind === "unmeasured") {
    throw new Error(
      "rowsOf: an unmeasured block reached the renderer — BUILD §12 omits its section instead."
    );
  }
  return block.items.value.map((item) => ({
    ...(item.label === undefined ? {} : { left: copy(item.label, item.vars) }),
    ...(item.lead === undefined ? {} : { lead: copy(item.lead.text, item.lead.vars) }),
    ...(item.href === undefined ? {} : { href: item.href }),
    ...(item.detail === undefined ? {} : { detail: item.detail.map((line) => copy(line.text, line.vars)) }),
    ...(item.links === undefined ? {} : { links: item.links.map((link) => ({ label: copy(link.label, link.vars), href: link.href })) }),
    ...(item.pill === undefined ? {} : { pill: copy(item.pill.text, item.pill.vars) }),
  }));
}

/** The rows of a kept `facts` block, rendered through `copy()`. */
export function factRowsOf(
  block: Extract<MailBlock, { block: "facts" }>
): readonly { label: string; value: string }[] {
  return block.items.map((item) => ({ label: copy(item.label), value: item.value }));
}

/** One drawn `stats` row. `value` is `null` when unmeasured and `line` says so; otherwise `line` is what the figure is read against. */
export interface StatRowText {
  readonly label: string;
  readonly value: string | null;
  readonly line: string | null;
  readonly detail: readonly string[];
}

/** A kept `stats` group's rows. An unmeasured number is its line, never a zero. */
export function statRowsOf(block: Extract<MailBlock, { block: "stats" }>): readonly StatRowText[] {
  return keptStatRows(block).map((item) => {
    const label = copy(item.label);
    const detail = (item.detail ?? []).map((line) => copy(line.text, line.vars));
    if (item.value.kind === "unmeasured") {
      return {
        label,
        value: null,
        line: item.unmeasuredLine === undefined ? null : copy(item.unmeasuredLine, item.unmeasuredVars),
        detail,
      };
    }
    return {
      label,
      value: formatStat(item.value, item.format),
      line: item.note === undefined ? null : copy(item.note.text, item.note.vars),
      detail,
    };
  });
}
