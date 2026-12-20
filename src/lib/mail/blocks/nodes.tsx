// BUILD §12 · §2.1 · §2.3 — the arms as `react-email` components, so escaping and Outlook padding are the library's.
// Omission is `omit.ts`'s, rows are `rows.ts`'s, sentences are `copy()`'s and styles are `tokens.ts` names: no hex, font stack or sentence here.
// A mail has no stylesheet, so `<Mono>` writes §2.3's mono tabular numerals inline and every numeral goes through it.
import type { ReactNode } from "react";
import { Button, Column, Heading, Link, Row, Text } from "react-email";
import { copy } from "@/lib/presentation/copy";
import { generatedLabel } from "@/lib/presentation/generated";
import { token } from "../shell/tokens";
import { formatStat } from "./format";
import { isMeasuredEmpty, omittedIndexes } from "./omit";
import { BOX_RADIUS, Bars, Eyebrow, FULL, GAP, Mono, PRESENTATION, RIGHT, SMALL_SIZE, Tiles } from "./figures";
import { Founder, MailClock, OfferBand, PageFrame, Pill, PriceBlock, SolidButton, safeHref } from "./parts";
import { factRowsOf, rowsOf, statRowsOf, type RenderedRow, type StatRowText } from "./rows";
import type { MailBlock } from "./types";

/** The gap between two link buttons, in px; the cell holds `GAP` so it does not collapse. */
const GAP_PX = 8;
const HALF = "50%" as const;
/** `h3` by default, because the card's head carries the wordmark (S20); a mail that names its title takes `h1` and `h2`. */
const HEADING_TAG = { 1: "h1", 2: "h2", default: "h3" } as const;

/** Sizes off the type ladder, each where a board draws one and no rung is named: the headline figure and the title. */
const HERO_SIZE = "36px";
const TITLE_SIZE = "22px";

/** One block's cell; the styles sit on the `<td>`, where Outlook reads a font from. A long word (a domain, a search) may
 *  break rather than widen the mail past a 320px screen. */
function Block({ children, marker }: { children: ReactNode; marker: string }): ReactNode {
  return (
    <Row data-rk-block={marker}>
      <Column
        style={{
          padding: "0 0 16px 0",
          wordBreak: "break-word",
          fontFamily: token("--font-ui-mail"),
          fontSize: token("--t-body"),
          lineHeight: 1.5,
          color: token("--color-base-content"),
        }}
      >
        {children}
      </Column>
    </Row>
  );
}

/** Each tint's fill and line: `ok` good news, `quiet` a line to keep in mind, `accent` a notice. */
const TINTS = {
  ok: ["--ok-bg", "--ok-line"],
  quiet: ["--color-base-200", "--color-base-300"],
  accent: ["--accent-bg", "--accent-line"],
} as const;

/** The one tinted box, as a one-cell table, since inboxes keep a cell's background where they drop a `div`'s. Its 1px line keeps the
 *  edge where a forced-dark inbox strips the fill. */
function TintBox({ tone, children }: { tone: keyof typeof TINTS; children: ReactNode }): ReactNode {
  const [fill, line] = TINTS[tone];
  return (
    <table role={PRESENTATION} width={FULL} cellPadding={0} cellSpacing={0} border={0} style={{ borderCollapse: "separate" }}>
      <tbody>
        <tr>
          <td
            data-rk-tone={tone}
            style={{
              padding: "14px 16px",
              background: token(fill),
              border: `1px solid ${token(line)}`,
              borderRadius: BOX_RADIUS,
              fontSize: SMALL_SIZE,
              lineHeight: 1.5,
              color: token("--color-base-content"),
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** The line under a number, where one travels with it. */
function Note({ children }: { children: string }): ReactNode {
  return (
    <div style={{ fontSize: token("--t-sm"), color: token("--ink-3"), paddingTop: "4px" }}>
      {children}
    </div>
  );
}

const RULED_CELL = {
  padding: "6px 0",
  borderBottom: `1px solid ${token("--color-base-300")}`,
} as const;

const FACT_CELL = {
  padding: "7px 0",
  borderBottom: `1px solid ${token("--color-base-300")}`,
  fontSize: token("--t-sm"),
} as const;

/** A bordered text link: every action after the one solid button. 12px above and below a 20px line is a 44px target. */
const LINK_BUTTON = {
  padding: "12px 16px",
  border: `1px solid ${token("--accent-line")}`,
  borderRadius: token("--r-field"),
  color: token("--color-primary"),
  fontFamily: token("--font-ui-mail"),
  fontSize: token("--t-body"),
  fontWeight: 600,
  lineHeight: "20px",
} as const;

/** A row's controls as bordered text buttons in a layout table: no image, so they work with images off. */
function LinkButtons({ links, spaced }: { links: readonly { label: string; href: string }[]; spaced: boolean }): ReactNode {
  return (
    <table role={PRESENTATION} cellPadding={0} cellSpacing={0} border={0} style={{ marginTop: spaced ? "12px" : "4px" }}>
      <tbody>
        <tr>
          {links.flatMap((link, at) => [
            ...(at === 0 ? [] : [<td key={`gap-${at}`} width={GAP_PX} style={{ fontSize: 0 }}>{GAP}</td>]),
            <td key={at}>
              <Button href={link.href} style={LINK_BUTTON}>
                {link.label}
              </Button>
            </td>,
          ])}
        </tr>
      </tbody>
    </table>
  );
}

function RuledRows({
  label,
  rows,
  emptyLine,
}: {
  label: string | null;
  rows: readonly RenderedRow[];
  emptyLine: string | null;
}): ReactNode {
  if (emptyLine !== null) {
    return (
      <>
        {label === null ? null : <Eyebrow>{label}</Eyebrow>}
        <Text style={{ margin: 0, fontSize: token("--t-body"), lineHeight: 1.55, color: token("--ink-2") }}>
          {emptyLine}
        </Text>
      </>
    );
  }
  return (
    <>
      {label === null ? null : <Eyebrow>{label}</Eyebrow>}
      {rows.map((item, index) => (
        <Row key={index}>
          <Column style={{ ...RULED_CELL, ...(item.links === undefined ? {} : { padding: "16px 0" }), color: token("--color-base-content") }}>
            {item.lead === undefined ? null : (
              <div style={{ fontSize: SMALL_SIZE, lineHeight: 1.5, color: token("--ink-2"), paddingBottom: "6px" }}>{item.lead}</div>
            )}
            {item.left === undefined ? null : item.href === undefined ? (
              // A row under a lead is a page: its search is the row's title.
              item.lead === undefined ? item.left : <div style={{ fontSize: token("--h4"), fontWeight: 700, lineHeight: 1.35 }}>{item.left}</div>
            ) : (
              <Link href={item.href} style={{ color: token("--color-primary") }}>
                {item.left}
              </Link>
            )}
            {/* A real space, so copied or unstyled text never runs the label into its status. */}
            {item.pill === undefined ? null : " "}
            {item.pill === undefined ? null : (
              <span style={{ paddingLeft: "8px" }}>
                <Pill>{item.pill}</Pill>
              </span>
            )}
            {(item.detail ?? []).map((line, at) => (
              <div key={at} style={{ paddingTop: "6px", fontSize: item.lead === undefined ? token("--t-sm") : SMALL_SIZE, lineHeight: 1.5, color: token("--ink-2") }}>
                {line}
              </div>
            ))}
            {item.links === undefined || item.links.length === 0 ? null : <LinkButtons links={item.links} spaced={item.left !== undefined} />}
          </Column>
        </Row>
      ))}
    </>
  );
}

/** S20's hairline-ruled mono `dl`; its rows are `Row`/`Column`, since inboxes lay out a `dl`'s own display least predictably. */
function Facts({ rows, body }: { rows: readonly { label: string; value: string }[]; body: boolean }): ReactNode {
  const face = token(body ? "--font-ui-mail" : "--font-mono-mail");
  return (
    <dl style={{ margin: 0 }}>
      {rows.map((item, index) => (
        <Row key={index}>
          {/* A label wraps only at spaces: the block's break-word would let this cell shrink and split "search" mid-word. */}
          <Column style={{ ...FACT_CELL, fontFamily: face, color: token("--ink-2"), wordBreak: "normal" }}>
            {item.label}
          </Column>
          {/* A value with no space (a record, an address) may break anywhere rather than widen the mail; words wrap at spaces. */}
          <Column align={RIGHT} style={{ ...FACT_CELL, color: token("--color-base-content"), ...(/\s/.test(item.value) ? {} : { wordBreak: "break-all" }) }}>
            {body ? <strong>{item.value}</strong> : <Mono>{item.value}</Mono>}
          </Column>
        </Row>
      ))}
    </dl>
  );
}

/** SPEC §8's headline number; its change is a second cell on the row, since an inbox that drops a float still lays out a table row. */
function Hero(a: {
  label: string;
  value: string;
  change: string | null;
  note: string | null;
}): ReactNode {
  return (
    <>
      <Eyebrow>{a.label}</Eyebrow>
      <Row>
        <Column
          style={{ fontSize: HERO_SIZE, lineHeight: 1.1, fontWeight: 700, color: token("--color-base-content") }}
        >
          <Mono>{a.value}</Mono>
        </Column>
        {a.change === null ? null : (
          <Column
            align={RIGHT}
            style={{
              verticalAlign: "bottom",
              fontSize: token("--t-body"),
              fontWeight: 700,
              color: token("--ink-2"),
            }}
          >
            <Mono>{a.change}</Mono>
          </Column>
        )}
      </Row>
      {a.note === null ? null : <Note>{a.note}</Note>}
    </>
  );
}

/** SPEC §8's numbers, two `Column`s to a `Row`: table cells are all an inbox lays out reliably. */
function Stats({
  items,
}: {
  items: readonly StatRowText[];
}): ReactNode {
  // What the figure is read against, or the unmeasured line in its place.
  const line = (text: string): ReactNode => (
    <div style={{ fontSize: token("--t-sm"), color: token("--ink-2"), paddingTop: "2px" }}>{text}</div>
  );
  const cell = (item: StatRowText, key: number): ReactNode => (
    // A gutter on the cell, so a long left label does not run into the right one on a phone.
    <Column
      key={key}
      width={HALF}
      style={{ width: HALF, verticalAlign: "top", padding: "0 12px 12px 0" }}
    >
      <div
        style={{
          fontSize: token("--t-eyebrow"),
          textTransform: "uppercase",
          letterSpacing: "0.04em",
          color: token("--ink-3"),
          paddingBottom: "2px",
        }}
      >
        {item.label}
      </div>
      {item.value === null ? null : (
        <div style={{ fontSize: token("--h3"), fontWeight: 700, color: token("--color-base-content") }}>
          {item.before === null ? null : (
            <span style={{ fontSize: token("--t-sm"), fontWeight: 400, color: token("--ink-2"), paddingRight: "6px" }}>
              {item.before}
            </span>
          )}
          <Mono>{item.value}</Mono>
          {item.change === null ? null : (
            <span
              style={{
                fontSize: token("--t-sm"),
                fontWeight: 700,
                color: token("--ink-2"),
                paddingLeft: "6px",
              }}
            >
              <Mono>{item.change}</Mono>
            </span>
          )}
        </div>
      )}
      {item.line === null ? null : line(item.line)}
    </Column>
  );

  const pairs: ReactNode[] = [];
  for (let index = 0; index < items.length; index += 2) {
    const left = items[index];
    const right = items[index + 1];
    pairs.push(
      <Row key={index}>
        {left === undefined ? null : cell(left, index)}
        {right === undefined ? <Column width={HALF} style={{ width: HALF }} /> : cell(right, index + 1)}
      </Row>
    );
  }
  return <>{pairs}</>;
}

/** The one solid button, or a bordered text link for a second action, so no mail carries two fills. */
function Action({
  label,
  href,
  variant,
}: {
  label: string;
  href: string;
  variant: "primary" | "secondary";
}): ReactNode {
  const safe = safeHref(href);
  if (safe === null) {
    return <Text style={{ margin: 0, fontSize: token("--t-body"), lineHeight: 1.55 }}>{label}</Text>;
  }
  return variant === "primary" ? (
    <SolidButton label={label} href={safe} fill={token("--color-primary")} ink={token("--color-primary-content")} />
  ) : (
    <Button href={safe} data-rk-action={variant} style={LINK_BUTTON}>
      {label}
    </Button>
  );
}

/** One arm as its node; every value it states was kept by `omit.ts`. */
function arm(block: MailBlock): ReactNode {
  switch (block.block) {
    case "heading":
      return (
        <Heading
          as={HEADING_TAG[block.level ?? "default"]}
          style={{
            margin: block.level === 2 ? "8px 0 0" : 0,
            fontSize: block.level === 1 ? TITLE_SIZE : block.level === 2 ? token("--h4") : token("--h3"),
            fontWeight: block.level === 1 ? 800 : 700,
            lineHeight: 1.3,
            letterSpacing: block.level === 2 ? "normal" : "-0.02em",
            color: token("--color-base-content"),
          }}
        >
          {copy(block.text, block.vars)}
        </Heading>
      );
    case "paragraph":
      return block.tone === undefined ? (
        <Text style={{ margin: 0, fontSize: token("--t-body"), lineHeight: 1.5 }}>
          {copy(block.text, block.vars)}
        </Text>
      ) : (
        <TintBox tone={block.tone}>
          {[block, ...(block.more ?? [])].map((line, at) => (
            <div key={at} style={at === 0 && block.more !== undefined ? { fontWeight: 700 } : {}}>{copy(line.text, line.vars)}</div>
          ))}
        </TintBox>
      );
    case "stat":
      return (
        <>
          <Eyebrow>{copy(block.label)}</Eyebrow>
          <div style={{ fontSize: token("--h2"), fontWeight: 700, color: token("--color-base-content") }}>
            <Mono>{formatStat(block.value, block.format)}</Mono>
          </div>
          {/* The note travels with its value: this arm is reached only when the value was kept. */}
          {block.note === undefined ? null : <Note>{copy(block.note)}</Note>}
        </>
      );
    case "list": {
      const label = block.label === undefined ? null : copy(block.label);
      return isMeasuredEmpty(block) ? (
        <RuledRows label={label} rows={[]} emptyLine={copy(block.emptyLine, block.emptyVars)} />
      ) : (
        <RuledRows label={label} rows={rowsOf(block)} emptyLine={null} />
      );
    }
    case "facts":
      return <Facts rows={factRowsOf(block)} body={block.face === "body"} />;
    case "hero":
      return (
        <Hero
          label={copy(block.label)}
          value={formatStat(block.value, block.format)}
          change={
            block.change === undefined || block.change.kind === "unmeasured"
              ? null
              : formatStat(block.change, "delta")
          }
          note={block.note === undefined ? null : copy(block.note)}
        />
      );
    case "stats":
      return block.shape === "tiles" ? (
        <Tiles items={statRowsOf(block)} />
      ) : block.shape === "bars" ? (
        <Bars items={statRowsOf(block)} />
      ) : (
        <Stats items={statRowsOf(block)} />
      );
    case "action":
      return (
        <Action label={copy(block.label, block.labelVars)} href={block.href} variant={block.variant ?? "primary"} />
      );
    case "notice":
      return <TintBox tone="accent">{copy(block.text, block.vars)}</TintBox>;
    case "pageBody":
      return (
        <PageFrame
          label={generatedLabel({ pageTitle: block.pageTitle, written: block.written }).label}
          markdown={block.markdown}
          address={block.address === undefined ? null : block.address}
          badge={block.badge === undefined ? null : copy(block.badge)}
          lang={block.lang ?? null}
          title={block.pageHref === undefined ? null : { text: block.pageTitle, href: safeHref(block.pageHref) }}
          notes={(block.notes ?? []).map((note) => ({ heading: note.heading, lines: note.lines.map((line) => copy(line.text, line.vars)) }))}
        />
      );
    case "pill":
      return <Pill>{copy(block.text, block.vars)}</Pill>;
    case "offerBand":
      return <OfferBand at={block.at} />;
    case "founder": {
      const name = block.name ?? null;
      return (
        <Founder
          byline={name === null ? null : copy("mail.founder.byline", { name })}
          line={copy(block.text, block.vars)}
        />
      );
    }
    case "clock":
      return <MailClock line={copy("offer.banner.timer", block.vars)} src={block.src} alt={copy("mail.clock.alt", block.vars)} />;
    case "priceBlock":
      return <PriceBlock at={block.at} label={copy(block.action.label, block.action.labelVars)} href={safeHref(block.action.href)} />;
  }
}

/** The kept blocks as the frame's nodes, with the same `omitted` indexes the text renderer returns. */
export function blockNodes(blocks: readonly MailBlock[]): {
  nodes: ReactNode;
  omitted: readonly number[];
} {
  const omitted = omittedIndexes(blocks);
  const dropped = new Set(omitted);
  const kept: ReactNode[] = [];

  for (const [index, block] of blocks.entries()) {
    if (dropped.has(index)) continue;
    kept.push(
      <Block key={index} marker={block.block}>
        {arm(block)}
      </Block>
    );
  }

  return { nodes: <>{kept}</>, omitted };
}
