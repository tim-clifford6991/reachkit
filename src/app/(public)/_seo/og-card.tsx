// The share pictures' one drawing. The renderer (satori) reads no stylesheet and lays out flex only, so colours are
// the resolved tokens a mail uses and the faces are handed over as bytes.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type React from "react";
import { ImageResponse } from "next/og";
import { copy } from "@/lib/presentation/copy";
import { token } from "@/lib/mail/shell/tokens";
import {
  MARK_BOX,
  MARK_CHIP,
  MARK_DOME,
  MARK_FADE,
  MARK_INK,
  MARK_RADIUS,
  MARK_UNFILLED,
} from "@/lib/brand/mark";
import { OG_SIZE } from "./picture";

const FACE = "Plus Jakarta Sans";
/** The letters outside Latin-1, in a file of their own. */
const FACE_EXT = `${FACE} Ext`;

/** `.woff`, because the renderer reads no `.woff2`. Each path is written out so the build traces the file. */
const readFaces = () =>
  Promise.all([
    readFile(join(process.cwd(), "node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff")).then((data) => ({ name: FACE, weight: 600 as const, data })),
    readFile(join(process.cwd(), "node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff")).then((data) => ({ name: FACE, weight: 800 as const, data })),
    readFile(join(process.cwd(), "node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-600-normal.woff")).then((data) => ({ name: FACE_EXT, weight: 600 as const, data })),
    readFile(join(process.cwd(), "node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-800-normal.woff")).then((data) => ({ name: FACE_EXT, weight: 800 as const, data })),
  ]);
let faces: ReturnType<typeof readFaces> | undefined;

/** The picture as a PNG. Without the faces it is drawn in the renderer's own: a link is never left with no picture. */
export async function drawn(
  card: React.JSX.Element,
  size: { width: number; height: number } = OG_SIZE,
  headers?: Record<string, string>
): Promise<ImageResponse> {
  faces ??= readFaces();
  const fonts = await faces.catch(() => {
    faces = undefined;
    return undefined;
  });
  return new ImageResponse(card, { ...size, ...(fonts && { fonts }), ...(headers && { headers }) });
}

export const FONT_FAMILY = `${FACE}, ${FACE_EXT}`;

const LINE = 1.1;
/** A letter's mean width at weight 800, in its own size, with room to spare. */
const LETTER = 0.57;

/** The largest size, down to 40, at which `text` fits the box and no word is broken. */
export function fitted(text: string, box: { width: number; height: number }, most: number): number {
  const longest = Math.max(...text.split(/\s+/).map((word) => word.length));
  for (let size = most; size > 40; size -= 4) {
    const perLine = Math.floor(box.width / (size * LETTER));
    let lines = 1;
    let used = 0;
    for (const word of text.split(/\s+/)) {
      if (used > 0 && used + 1 + word.length > perLine) {
        lines += 1;
        used = 0;
      }
      used += (used > 0 ? 1 : 0) + word.length;
    }
    if (longest <= perLine && lines * size * LINE <= box.height) return size;
  }
  return 40;
}

export function Headline(p: { text: string; size: number }): React.JSX.Element {
  return (
    <div style={{ display: "flex", fontSize: p.size, fontWeight: 800, lineHeight: LINE, letterSpacing: "-0.03em", wordBreak: "break-word" }}>
      {p.text}
    </div>
  );
}

/** The home's picture is on the brand's purple, to stand out in a chat; every other is light. */
const GROUNDS = {
  light: {
    ground: token("--accent-bg"),
    ink: token("--color-base-content"),
    pill: token("--color-primary"),
    pillInk: token("--color-primary-content"),
    dome: token("--color-primary"),
  },
  purple: {
    ground: token("--brand"),
    ink: token("--color-primary-content"),
    pill: token("--color-primary-content"),
    pillInk: token("--color-primary"),
    dome: MARK_INK,
  },
};
type Ground = (typeof GROUNDS)[keyof typeof GROUNDS];

/** Paint, not sentences: the two gradients, and the dome's own box inside the mark's. */
const MARK_ID = "mark";
const DOME_ID = "dome";
const DOME_BOX = "8 26 48 24";

const PAD = 72;
const INNER = OG_SIZE.width - 2 * PAD;

/** The mark's fade. Called, not mounted: the renderer draws no component inside an `<svg>`. */
function fade(id: string, colour: string): React.JSX.Element {
  return (
    <linearGradient id={id} x1={MARK_FADE.x1} y1={MARK_FADE.y1} x2={MARK_FADE.x2} y2={MARK_FADE.y2}>
      <stop offset={MARK_FADE.from} stopColor={colour} />
      <stop offset={1} stopColor={colour} stopOpacity={MARK_FADE.toOpacity} />
    </linearGradient>
  );
}

function Mark(p: { size: number }): React.JSX.Element {
  return (
    <svg width={p.size} height={p.size} viewBox={`0 0 ${MARK_BOX} ${MARK_BOX}`} fill={MARK_UNFILLED}>
      <defs>{fade(MARK_ID, MARK_INK)}</defs>
      <rect width={MARK_BOX} height={MARK_BOX} rx={MARK_RADIUS} fill={MARK_CHIP} />
      <path d={MARK_DOME} fill={`url(#${MARK_ID})`} />
    </svg>
  );
}

/** The brand over whatever the picture says, with the mark's dome rising large behind it. */
function Card(p: { ground: Ground; children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        ...OG_SIZE,
        padding: PAD,
        background: p.ground.ground,
        color: p.ground.ink,
        fontFamily: FONT_FAMILY,
      }}
    >
      <svg width={960} height={480} viewBox={DOME_BOX} fill={MARK_UNFILLED} style={{ position: "absolute", right: -240, bottom: 0, opacity: 0.16 }}>
        <defs>{fade(DOME_ID, p.ground.dome)}</defs>
        <path d={MARK_DOME} fill={`url(#${DOME_ID})`} />
      </svg>
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <Mark size={72} />
        <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: "-0.03em" }}>{copy("chrome.wordmark")}</div>
      </div>
      {p.children}
    </div>
  );
}

export function HeadlineCard(p: { headline: string; home?: boolean }): React.JSX.Element {
  const ground = p.home ? GROUNDS.purple : GROUNDS.light;
  return (
    <Card ground={ground}>
      <Headline text={p.headline} size={fitted(p.headline, { width: INNER, height: 300 }, 112)} />
      <div
        style={{
          display: "flex",
          alignSelf: "flex-start",
          padding: "12px 32px",
          borderRadius: token("--r-pill"),
          background: ground.pill,
          color: ground.pillInk,
          fontSize: 40,
          fontWeight: 800,
        }}
      >
        {copy("meta.og.free")}
      </div>
    </Card>
  );
}

export function ReportCard(p: { domain: string; score: number; band: string }): React.JSX.Element {
  return (
    <Card ground={GROUNDS.light}>
      <Headline text={p.domain} size={fitted(p.domain, { width: INNER, height: 130 }, 88)} />
      <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
        <div style={{ display: "flex", fontSize: 224, fontWeight: 600, lineHeight: 1, letterSpacing: "-0.03em", color: token("--color-primary") }}>
          {String(p.score)}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600, color: token("--ink-2") }}>{copy("verdict.score.label")}</div>
          <div style={{ display: "flex", fontSize: 72, fontWeight: 800, letterSpacing: "-0.03em" }}>{p.band}</div>
        </div>
      </div>
    </Card>
  );
}
