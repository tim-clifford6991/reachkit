// BUILD §12 — the only vocabulary a mail template may speak: a closed set of arms, no free-string escape hatch.
// Every absent-able value is a `Measured<T>`, so no template formats a number or skips BUILD §12's omission; every sentence is a `CopyKey`.
// `pageBody` carries the draft itself with what `generatedLabel()` needs, so model text never reaches a mail unlabelled (ADR-012).
import type { Measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";

/** Named slot values a sentence may carry. `copy()`'s own `vars` shape. */
export type CopyVars = Readonly<Record<string, string | number>>;

/** One `list` row. It carries no format of its own, which would be a second numeral formatter. */
export interface ListRow {
  /** Absent on a row that is only its links. */
  readonly label?: CopyKey;
  readonly vars?: CopyVars;
  /** A small line above the row's own, such as a page's day. */
  readonly lead?: { readonly text: CopyKey; readonly vars?: CopyVars };
  /** The HTML body links the row; the twin writes the address beside it. */
  readonly href?: string;
  /** Lines under the row's own, in order. */
  readonly detail?: readonly { readonly text: CopyKey; readonly vars?: CopyVars }[];
  /** Bordered link buttons on one line under the row: text, so they work with images off. */
  readonly links?: readonly { readonly label: CopyKey; readonly vars?: CopyVars; readonly href: string }[];
  /** A tinted status word beside the row's own line. */
  readonly pill?: { readonly text: CopyKey; readonly vars?: CopyVars };
}

/** One row of the shell's mono `dl` between the short line and the button (UI-SPEC S20). */
export interface FactRow {
  readonly label: CopyKey;
  readonly labelVars?: CopyVars;
  /** Already written (a domain, a `formatStat` number, a `copy()` band word): a datum, not a sentence, so not a key. */
  readonly value: string;
}

/** How a number is written; a fifth form is a change to this union, not a caller's string. */
export type StatFormat = "integer" | "delta" | "perMonth" | "percent";

/** One number in a `stats` group; an unmeasured number omits its row, never the group (SPEC §8). */
export interface StatRow {
  readonly label: CopyKey;
  readonly labelVars?: CopyVars;
  readonly value: Measured<number>;
  readonly format: StatFormat;
  /** Omitted on its own when unmeasured: a "0" change nobody measured would be a claim. */
  readonly change?: Measured<number>;
  /** A written word that stands before the figure: "at least". */
  readonly before?: CopyKey;
  /** What the figure is read against (range, sample, window); it travels with the figure. */
  readonly note?: { readonly text: CopyKey; readonly vars?: CopyVars };
  /** Lines under the note, measured or not: a tile's change on the week before, then Visits' clicks through. */
  readonly detail?: readonly { readonly text: CopyKey; readonly vars?: CopyVars }[];
  /** SPEC §8: an unmeasured row with this line is kept and says so; without it the row is omitted. Never a zero. */
  readonly unmeasuredLine?: CopyKey;
  readonly unmeasuredVars?: CopyVars;
  /** The whole a `bars` row is drawn against. */
  readonly of?: number;
}

export type MailBlock =
  | {
      readonly block: "heading";
      readonly text: CopyKey;
      readonly vars?: CopyVars;
      /** 1 is the mail's own title, 2 a section under it; absent keeps the shell's one heading step. */
      readonly level?: 1 | 2;
    }
  | {
      readonly block: "paragraph";
      readonly text: CopyKey;
      readonly vars?: CopyVars;
      /** A tinted box: `ok` for good news, `quiet` for a line to keep in mind. The text twin ignores it. */
      readonly tone?: "ok" | "quiet";
      /** Lines under the first, in the same box. */
      readonly more?: readonly { readonly text: CopyKey; readonly vars?: CopyVars }[];
    }
  | {
      readonly block: "stat";
      readonly label: CopyKey;
      readonly value: Measured<number>;
      readonly format: StatFormat;
      /** Omitted with its value, so no disclosure stands beside a dropped number. */
      readonly note?: CopyKey;
    }
  | {
      readonly block: "list";
      /** The eyebrow over the rows; absent where a heading above already names them. */
      readonly label?: CopyKey;
      readonly items: Measured<readonly ListRow[]>;
      /** A measured-empty list states this line; an unmeasured one is omitted. */
      readonly emptyLine: CopyKey;
      readonly emptyVars?: CopyVars;
    }
  | {
      /** The shell's label/value `dl`; empty drops the block. Not `Measured`: a fact is what the mail is about, and a
       *  row that depends on a measurement is left out by the template that knows it. */
      readonly block: "facts";
      readonly items: readonly FactRow[];
      /** `body` sets a row in the mail's text face, where the rows are figures a reader scans rather than data. */
      readonly face?: "body";
    }
  | {
      /** SPEC §8's one headline number up top. Unmeasured omits the block and its change with it. */
      readonly block: "hero";
      readonly label: CopyKey;
      readonly value: Measured<number>;
      readonly format: StatFormat;
      readonly change?: Measured<number>;
      readonly note?: CopyKey;
    }
  | {
      /** SPEC §8's four Overview numbers with change, as one group laid two to a row so a dropped number leaves no gap. */
      readonly block: "stats";
      readonly items: readonly StatRow[];
      /** `tiles` draws each number in its own tinted box; `bars` draws each against its `of`. The text twin ignores it. */
      readonly shape?: "tiles" | "bars";
    }
  | {
      readonly block: "action";
      readonly label: CopyKey;
      readonly labelVars?: CopyVars;
      readonly href: string;
      /** `primary` (the default) is the mail's one solid fill; `secondary` is a bordered text link. */
      readonly variant?: "primary" | "secondary";
    }
  | { readonly block: "notice"; readonly text: CopyKey; readonly vars?: CopyVars }
  | {
      /** Drawn as a page in a frame; the address bar and badge only where the caller has a stored address and state. */
      readonly block: "pageBody";
      readonly pageTitle: string;
      readonly written: boolean;
      readonly markdown: string;
      readonly address?: string;
      readonly badge?: CopyKey;
      /** The page's own language, set on its lines, since a German page's lines sit inside an English mail. */
      readonly lang?: string;
      /** Where the page itself is read: the frame then draws its title, linked there. */
      readonly pageHref?: string;
      /** Where each part came from, under the first lines: the opening's note, then section headings (model text) with theirs. */
      readonly notes?: readonly { readonly heading: string | null; readonly lines: readonly { readonly text: CopyKey; readonly vars?: CopyVars }[] }[];
    }
  | {
      /** A tinted status word, never a solid fill: its text carries the state. */
      readonly block: "pill";
      readonly text: CopyKey;
      readonly vars?: CopyVars;
    }
  | {
      /** The sale's name, drawn only while a sale is open at `at`; the figures are `launch.ts`'s. */
      readonly block: "offerBand";
      readonly at: Date;
    }
  | {
      /** The founder's photo, name and one line. `name` is the stored byline's, filled in at the send; unread draws the line alone. */
      readonly block: "founder";
      readonly text: CopyKey;
      readonly vars?: CopyVars;
      readonly name?: string | null;
    }
  | {
      /** The price at `at` on the offer's fill, with the mail's one button inside it: struck standard price and tag only in a sale. */
      readonly block: "priceBlock";
      readonly at: Date;
      readonly action: { readonly label: CopyKey; readonly labelVars?: CopyVars; readonly href: string };
    }
  | {
      /** The sale's clock: the end as text, then the picture `src` draws at each open. The text twin says `twin`, true at send. */
      readonly block: "clock";
      readonly src: string;
      readonly vars: CopyVars;
      readonly twin: CopyKey;
    };

/** The arms that depend on a measurement; `shell/compose.ts`'s nothing-to-report line counts over these.
 *  `facts` is not one: its rows restate the heading, so losing them is not losing the mail's point. */
export const CONDITIONAL_BLOCKS = ["stat", "hero", "stats", "list"] as const;

export function isConditional(block: MailBlock): boolean {
  return (CONDITIONAL_BLOCKS as readonly string[]).includes(block.block);
}
