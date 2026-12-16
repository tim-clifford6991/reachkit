// SPEC §8 — a selling mail's clock. A mail runs no script, so the one clock it can show is a picture drawn when the inbox fetches it:
// a minute of seconds from the sale's end in `launch.ts`, played once and held. Nothing from the request reaches the picture, and it
// logs no address. Satori lays out flexbox only, and resolves no custom property, so colours are `tokens.ts`'s resolved values.
import { ImageResponse } from "next/og";
import type React from "react";
import sharp from "sharp";
import { SALES, clockParts, offerSlots } from "@/lib/account/offer/launch";
import { token } from "@/lib/mail/shell/tokens";
import { copy, type CopyKey } from "@/lib/presentation/copy";

export const dynamic = "force-dynamic";

/** Twice the size the mail shows it, so it stays sharp on a dense screen. */
const SIZE = { width: 600, height: 120 } as const;
/** One frame a second for a minute, then the last frame holds. */
const FRAMES = 60;
const CHIP = { width: 138, height: 96 } as const;
const UNITS = ["offer.clock.days", "offer.clock.hours", "offer.clock.minutes", "offer.clock.seconds"] as const satisfies readonly CopyKey[];
// The CDN keeps one drawing a second per region however many inboxes open at once; the inbox keeps none.
const LIVE = { "Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "max-age=1" };
// Once the sale is over the picture never changes again.
const ENDED = { "Cache-Control": "public, max-age=86400", "Vercel-CDN-Cache-Control": "max-age=31536000" };

const NOT_FOUND = (): Response => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

function Canvas({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "space-between", background: token("--color-base-100") }}>
      {children}
    </div>
  );
}

/** One chip like the web card's; its figure sits in a fixed-width box, so a changing digit moves nothing. */
function Chip({ value, unit }: { value: number; unit: CopyKey }): React.JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", ...CHIP, borderRadius: 18, background: token("--color-base-200") }}>
      <div style={{ display: "flex", justifyContent: "flex-end", width: 66, fontSize: 52, fontWeight: 700, color: token("--color-base-content") }}>
        {String(value).padStart(2, "0")}
      </div>
      <div style={{ display: "flex", marginLeft: 4, fontSize: 26, color: token("--ink-2") }}>{copy(unit)}</div>
    </div>
  );
}

/** Days, hours and minutes, with the last chip's place left empty for the seconds. */
function Head({ parts }: { parts: readonly number[] }): React.JSX.Element {
  return (
    <Canvas>
      {UNITS.slice(0, 3).map((unit, i) => (
        <Chip key={unit} value={parts[i] ?? 0} unit={unit} />
      ))}
      <div style={{ display: "flex", ...CHIP }} />
    </Canvas>
  );
}

/** What is true once the sale is over: no chips and no zeros, only the end and the price now. */
function Ended({ ends }: { ends: number }): React.JSX.Element {
  return (
    <Canvas>
      <div style={{ display: "flex", width: "100%", justifyContent: "center", fontSize: 26, color: token("--color-base-content") }}>
        {copy("mail.clock.ended", offerSlots(new Date(ends - 1)))}
      </div>
    </Canvas>
  );
}

async function png(node: React.JSX.Element, size: { width: number; height: number } = SIZE): Promise<Buffer> {
  return Buffer.from(await new ImageResponse(node, size).arrayBuffer());
}

/** Draws once per key; a failed drawing is forgotten, so the next request tries again. */
function keep(store: Map<string, Promise<Buffer>>, key: string, draw: () => Promise<Buffer>): Promise<Buffer> {
  const known = store.get(key);
  if (known !== undefined) return known;
  const made = draw();
  store.set(key, made);
  made.catch(() => store.delete(key));
  return made;
}

// Only sixty seconds chips exist, so a warm instance draws none of them again.
const secondsChips = new Map<string, Promise<Buffer>>();

/** The minute from the UTC second `second`; a frame past the end is the ended picture, never zeros. */
async function clockGif(ends: number, second: number): Promise<Uint8Array<ArrayBuffer>> {
  const drawn = new Map<string, Promise<Buffer>>();
  const frames = await Promise.all(
    Array.from({ length: FRAMES }, async (_, i) => {
      if (second + i >= ends / 1000) return keep(drawn, "ended", () => png(<Ended ends={ends} />));
      const [days, hours, minutes, seconds] = clockParts(ends, second + i);
      const head = await keep(drawn, `${days}:${hours}:${minutes}`, () => png(<Head parts={[days, hours, minutes]} />));
      const chip = await keep(secondsChips, String(seconds), () => png(<Chip value={seconds} unit={UNITS[3]} />, CHIP));
      return sharp(head).composite([{ input: chip, left: SIZE.width - CHIP.width, top: (SIZE.height - CHIP.height) / 2 }]).png({ compressionLevel: 0 }).toBuffer();
    })
  );
  const gif = sharp(frames, { join: { animated: true } }).gif({ delay: frames.map(() => 1000), loop: 1, colours: 16, effort: 1, dither: 0 });
  return new Uint8Array(await gif.toBuffer());
}

export async function GET(request: Request, { params }: { params: Promise<{ sale: string }> }): Promise<Response> {
  const { sale: phase } = await params;
  const sale = SALES.find((one) => one.phase === phase);
  // A query string would only miss the CDN's copy, so it is refused before anything is drawn.
  if (sale === undefined || new URL(request.url).search !== "") return NOT_FOUND();
  const second = Math.floor(Date.now() / 1000);
  try {
    if (second * 1000 >= sale.ends) return new Response(new Uint8Array(await png(<Ended ends={sale.ends} />)), { headers: { "Content-Type": "image/png", ...ENDED } });
    return new Response(await clockGif(sale.ends, second), { headers: { "Content-Type": "image/gif", ...LIVE } });
  } catch (error) {
    // No picture rather than a wrong one: the inbox shows the alt text, which names the end.
    console.error("offer/clock: not drawn", error);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
