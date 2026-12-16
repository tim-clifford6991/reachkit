// BUILD §12 — the offer's parts, the page frame and the one solid button, as `react-email` tables with inline styles.
// Text on cell backgrounds, never an image or a transform, so each part survives images off and Outlook; colours are `tokens.ts` names.
import type { ReactNode } from "react";
import { Button, Column, Img, Link, Row } from "react-email";
import { token } from "../shell/tokens";
import { BOX_RADIUS, Eyebrow, FULL, PRESENTATION, RIGHT, SMALL_SIZE } from "./figures";
import { bandLinesOf, priceLinesOf } from "./offer";

const PRICE_SIZE = "30px";
const BUTTON_SIZE = "17px";
const CENTER = "center" as const;
const STRUCK = "line-through" as const;
const PRIMARY = "primary" as const;
/** A 224×192 copy of the owner's photo on the production host, since a mail has no origin and every open loads it; drawn at its own shape, as no inbox crops. */
const FOUNDER_PHOTO_SRC = "https://reachkit.app/brand/Tim_ProfilePic-224.jpg";
const FOUNDER_PHOTO_W = 56;
const FOUNDER_PHOTO_H = 48;
const FOUNDER_PHOTO_ALT = "";
/** Half the clock picture's drawn size, which fits the 311px column at 375. */
const CLOCK_W = 300;
const CLOCK_H = 60;

/** One cell holding a box, since inboxes keep a cell's background where they drop a `div`'s; its 1px line of the fill's own
 *  colour keeps the edge where a forced-dark inbox strips the fill. */
function Box({ fill, line, children }: { fill: string; line: string; children: ReactNode }): ReactNode {
  return (
    <table role={PRESENTATION} width={FULL} cellPadding={0} cellSpacing={0} border={0} style={{ borderCollapse: "separate" }}>
      <tbody>
        <tr>
          <td style={{ padding: "18px 20px", background: fill, border: `1px solid ${line}`, borderRadius: BOX_RADIUS }}>{children}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Only the two schemes an inbox should follow become an `href`; anything else is text, since a hostile link in a mail costs an account. */
export function safeHref(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.toString();
}

/** The mail's one solid button, full width and the largest thing in it: 14px above and below a 20px line is 48px. */
export function SolidButton({ label, href, fill, ink }: { label: string; href: string; fill: string; ink: string }): ReactNode {
  return (
    <Button
      href={href}
      data-rk-action={PRIMARY}
      style={{
        display: "block",
        textAlign: CENTER,
        background: fill,
        color: ink,
        border: `1px solid ${fill}`,
        padding: "14px 18px",
        borderRadius: token("--r-field"),
        fontFamily: token("--font-ui-mail"),
        fontSize: BUTTON_SIZE,
        fontWeight: 700,
        lineHeight: "20px",
      }}
    >
      {label}
    </Button>
  );
}

/** A tinted status word: its text says the state, so the tint is never the only carrier of meaning. */
export function Pill({ children }: { children: string }): ReactNode {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: token("--r-pill"),
        background: token("--accent-bg"),
        border: `1px solid ${token("--accent-line")}`,
        color: token("--color-primary"),
        fontSize: token("--t-xs"),
        fontWeight: 700,
        lineHeight: "16px",
      }}
    >
      {children}
    </span>
  );
}

/** The open sale's name as a tint, so the price block stays the mail's one saturated fill; nothing once no sale is open. */
export function OfferBand({ at }: { at: Date }): ReactNode {
  const band = bandLinesOf(at);
  if (band === null) return null;
  return (
    <Box fill={token("--accent-bg")} line={token("--accent-line")}>
      <div style={{ fontSize: token("--t-eyebrow"), fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: token("--color-primary") }}>
        {band.eyebrow}
      </div>
      <div style={{ paddingTop: "4px", fontSize: token("--h4"), fontWeight: 800, lineHeight: 1.3, color: token("--color-base-content") }}>{band.launch}</div>
    </Box>
  );
}

/** The price on the offer's fill, read in one order: standard price with only its figure struck, the price, the tag, the lock line, the button. */
export function PriceBlock({ at, label, href }: { at: Date; label: string; href: string | null }): ReactNode {
  const lines = priceLinesOf(at);
  const white = token("--color-primary-content");
  return (
    <Box fill={token("--brand")} line={token("--brand")}>
      {lines.standard === null ? null : (
        <div style={{ fontSize: token("--t-body"), lineHeight: 1.4, color: white }}>
          {lines.standard.before}
          <span style={{ textDecoration: STRUCK }}>{lines.standard.figure}</span>
          {lines.standard.after}
        </div>
      )}
      <div style={{ paddingTop: "2px", fontSize: PRICE_SIZE, fontWeight: 800, lineHeight: 1.2, color: white }}>{lines.price}</div>
      {lines.tag === null ? null : (
        <div style={{ paddingTop: "8px" }}>
          <span style={{ display: "inline-block", padding: "3px 10px", border: `1px solid ${white}`, borderRadius: token("--r-pill"), fontSize: token("--t-sm"), fontWeight: 700, lineHeight: "16px", color: white }}>
            {lines.tag}
          </span>
        </div>
      )}
      {lines.lock === null ? null : <div style={{ paddingTop: "8px", fontSize: SMALL_SIZE, lineHeight: 1.5, color: white }}>{lines.lock}</div>}
      <div style={{ paddingTop: "16px" }}>
        {href === null ? (
          <div style={{ fontSize: token("--t-body"), color: white }}>{label}</div>
        ) : (
          <SolidButton label={label} href={href} fill={white} ink={token("--color-primary")} />
        )}
      </div>
    </Box>
  );
}

/** A page in a frame: the address bar and badge where the caller has them, then the generated label and the page's first lines. */
export function PageFrame(p: {
  label: string;
  markdown: string;
  address: string | null;
  badge: string | null;
  lang: string | null;
  title: { text: string; href: string | null } | null;
  notes: readonly { heading: string | null; lines: readonly string[] }[];
}): ReactNode {
  const note = { paddingTop: "4px", fontSize: token("--t-sm"), lineHeight: 1.5, color: token("--ink-2") } as const;
  return (
    <table role={PRESENTATION} width={FULL} cellPadding={0} cellSpacing={0} border={0} style={{ borderCollapse: "separate", border: `1px solid ${token("--color-base-300")}`, borderRadius: BOX_RADIUS }}>
      <tbody>
        {p.address === null && p.badge === null ? null : (
          <tr>
            <td style={{ padding: "8px 12px", background: token("--color-base-200"), borderBottom: `1px solid ${token("--color-base-300")}`, borderRadius: `${BOX_RADIUS} ${BOX_RADIUS} 0 0` }}>
              <Row>
                <Column style={{ fontFamily: token("--font-mono-mail"), fontSize: token("--t-xs"), lineHeight: 1.4, color: token("--ink-2"), wordBreak: "break-all" }}>
                  {p.address}
                </Column>
                {p.badge === null ? null : (
                  <Column align={RIGHT} style={{ paddingLeft: "8px", whiteSpace: "nowrap" }}>
                    <Pill>{p.badge}</Pill>
                  </Column>
                )}
              </Row>
            </td>
          </tr>
        )}
        <tr>
          <td style={{ padding: "14px 16px" }}>
            <Eyebrow>{p.label}</Eyebrow>
            {p.title === null ? null : (
              <div lang={p.lang ?? undefined} style={{ paddingBottom: "6px", fontSize: token("--h4"), fontWeight: 700, lineHeight: 1.35 }}>
                {p.title.href === null ? p.title.text : <Link href={p.title.href} style={{ color: token("--color-base-content") }}>{p.title.text}</Link>}
              </div>
            )}
            <div lang={p.lang ?? undefined} style={{ fontSize: SMALL_SIZE, lineHeight: 1.55, whiteSpace: "pre-wrap", color: token("--color-base-content") }}>
              {p.markdown}
            </div>
            {p.notes.map((part, at) => (
              <div key={at} style={{ paddingTop: "10px" }}>
                {part.heading === null ? null : <div lang={p.lang ?? undefined} style={{ fontSize: SMALL_SIZE, fontWeight: 700, lineHeight: 1.4, color: token("--color-base-content") }}>{part.heading}</div>}
                {part.lines.map((line, i) => <div key={i} style={note}>{line}</div>)}
              </div>
            ))}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** The end as text, then the clock picture at a fixed size, so nothing moves as it loads; not a link, so images off loses no control. */
export function MailClock({ line, src, alt }: { line: string; src: string; alt: string }): ReactNode {
  return (
    <>
      <div style={{ fontSize: token("--t-body"), lineHeight: 1.5, color: token("--color-base-content") }}>{line}</div>
      <Img src={src} width={CLOCK_W} height={CLOCK_H} alt={alt} style={{ display: "block", border: 0, marginTop: "8px", maxWidth: FULL, height: "auto" }} />
    </>
  );
}

/** The founder's photo and byline beside his one line, under a hairline; the photo's alt is empty, as the byline beside it already names him. */
export function Founder({ byline, line }: { byline: string | null; line: string }): ReactNode {
  return (
    <Row style={{ borderTop: `1px solid ${token("--color-base-300")}` }}>
      {byline === null ? null : (
        <Column width={FOUNDER_PHOTO_W + 12} style={{ width: `${FOUNDER_PHOTO_W + 12}px`, padding: "16px 12px 0 0", verticalAlign: "top" }}>
          <Img src={FOUNDER_PHOTO_SRC} width={FOUNDER_PHOTO_W} height={FOUNDER_PHOTO_H} alt={FOUNDER_PHOTO_ALT} style={{ display: "block", border: 0, borderRadius: BOX_RADIUS }} />
        </Column>
      )}
      <Column style={{ paddingTop: "16px", verticalAlign: "top" }}>
        {byline === null ? null : <div style={{ fontSize: SMALL_SIZE, fontWeight: 700, lineHeight: 1.4, color: token("--color-base-content") }}>{byline}</div>}
        <div style={{ paddingTop: byline === null ? 0 : "4px", fontSize: token("--t-body"), lineHeight: 1.5, color: token("--color-base-content") }}>{line}</div>
      </Column>
    </Row>
  );
}
