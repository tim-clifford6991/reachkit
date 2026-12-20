// BUILD §12 — the plain-text twin of the same block list, through the same omission, formatter and row builder.
// `composeMail()` renders both bodies from one list, so no template can author or forget the text body; only layout differs.
import { copy } from "@/lib/presentation/copy";
import { generatedLabel } from "@/lib/presentation/generated";
import { bandLinesOf, priceLinesOf } from "./offer";
import { formatStat } from "./format";
import { factRowsOf, rowsOf, statRowsOf, type RenderedRow } from "./rows";
import { isMeasuredEmpty, omittedIndexes } from "./omit";
import type { MailBlock } from "./types";

/** Blocks are separated by a blank line, rows within a block by one newline. */
const BLOCK_SEPARATOR = "\n\n";

function statLines(labelText: string, value: string, note: string | null): string {
  const head = `${labelText}: ${value}`;
  return note === null ? head : `${head}\n${note}`;
}

function rowLines(labelText: string | null, rows: readonly RenderedRow[], emptyLine: string | null): string {
  const head = labelText === null ? [] : [labelText];
  if (emptyLine !== null) return [...head, emptyLine].join("\n");
  // A row that leads somewhere writes its address beside it, as an action does.
  const lines = rows.map((item) => {
    const side = item.href;
    return [
      ...(item.lead === undefined ? [] : [item.lead]),
      // A status reads after its label, as the HTML draws it, on the label's own line so it cannot pair with the next row.
      ...(item.left === undefined ? [] : [side === undefined ? (item.pill === undefined ? item.left : `${item.left}: ${item.pill}`) : `${item.pill === undefined ? item.left : `${item.left} (${item.pill})`}: ${side}`]),
      ...(item.pill === undefined || item.left !== undefined ? [] : [item.pill]),
      ...(item.detail ?? []),
      ...(item.links ?? []).map((link) => actionLine(link.label, link.href)),
    ].join("\n");
  });
  return [...head, ...lines].join("\n");
}

/** BUILD §12's text action: the URL beside its label, never bare. */
function actionLine(labelText: string, href: string): string {
  return `${labelText}: ${href}`;
}

export function renderBlocksText(blocks: readonly MailBlock[]): {
  text: string;
  omitted: readonly number[];
} {
  const omitted = omittedIndexes(blocks);
  const dropped = new Set(omitted);
  const parts: string[] = [];

  for (const [index, block] of blocks.entries()) {
    if (dropped.has(index)) continue;
    switch (block.block) {
      case "heading":
        parts.push(copy(block.text, block.vars));
        break;
      case "paragraph":
        parts.push([block, ...(block.more ?? [])].map((line) => copy(line.text, line.vars)).join("\n"));
        break;
      case "stat":
        parts.push(
          statLines(
            copy(block.label),
            formatStat(block.value, block.format),
            block.note === undefined ? null : copy(block.note)
          )
        );
        break;
      case "list":
        parts.push(
          isMeasuredEmpty(block)
            ? rowLines(block.label === undefined ? null : copy(block.label), [], copy(block.emptyLine, block.emptyVars))
            : rowLines(block.label === undefined ? null : copy(block.label), rowsOf(block), null)
        );
        break;
      case "facts":
        // The `dl`'s twin: one `label: value` per line, in the same order.
        parts.push(factRowsOf(block).map((item) => `${item.label}: ${item.value}`).join("\n"));
        break;
      case "hero":
        // The headline number and, where measured, its change.
        parts.push(
          statLines(
            copy(block.label),
            block.change === undefined || block.change.kind === "unmeasured"
              ? formatStat(block.value, block.format)
              : `${formatStat(block.value, block.format)} (${formatStat(block.change, "delta")})`,
            block.note === undefined ? null : copy(block.note)
          )
        );
        break;
      case "stats":
        // One number per line, from the builder the HTML grid reads.
        parts.push(
          statRowsOf(block)
            .map((item) => {
              const value = item.before === null ? item.value : `${item.before} ${item.value}`;
              const figure = item.value === null ? null : item.change === null ? value : `${value} (${item.change})`;
              // An unmeasured number is its written line, where its figure would stand.
              return `${item.label}: ${[figure, item.line, ...item.detail].filter((part) => part !== null).join(" · ")}`;
            })
            .join("\n")
        );
        break;
      case "action":
        parts.push(actionLine(copy(block.label, block.labelVars), block.href));
        break;
      case "notice":
        parts.push(copy(block.text, block.vars));
        break;
      case "pageBody":
        parts.push(
          [
            ...(block.address === undefined ? [] : [block.address]),
            ...(block.badge === undefined ? [] : [copy(block.badge)]),
            ...(block.pageHref === undefined ? [] : [actionLine(block.pageTitle, block.pageHref)]),
            generatedLabel({ pageTitle: block.pageTitle, written: block.written }).label,
            block.markdown,
            ...(block.notes ?? []).flatMap((note) => [...(note.heading === null ? [] : [note.heading]), ...note.lines.map((line) => copy(line.text, line.vars))]),
          ].join("\n")
        );
        break;
      case "pill":
        parts.push(copy(block.text, block.vars));
        break;
      case "founder":
        parts.push([...(block.name == null ? [] : [copy("mail.founder.byline", { name: block.name })]), copy(block.text, block.vars)].join("\n"));
        break;
      case "offerBand": {
        const band = bandLinesOf(block.at);
        if (band !== null) parts.push([band.eyebrow, band.launch].join("\n"));
        break;
      }
      case "clock":
        parts.push(copy(block.twin, block.vars));
        break;
      case "priceBlock": {
        // The same order the block is read in, the standard price and the price as one sentence.
        const lines = priceLinesOf(block.at);
        const standard = lines.standard === null ? null : `${lines.standard.before}${lines.standard.figure}${lines.standard.after}`;
        parts.push(
          [
            standard === null ? lines.price : `${standard} ${lines.price}`,
            lines.tag,
            lines.lock,
            actionLine(copy(block.action.label, block.action.labelVars), block.action.href),
          ]
            .filter((line): line is string => line !== null)
            .join("\n")
        );
        break;
      }
    }
  }

  return { text: parts.join(BLOCK_SEPARATOR), omitted };
}
