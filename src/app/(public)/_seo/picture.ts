// What every share picture has in common, for the heads that name one and the routes that draw one.
import { createHash } from "node:crypto";

/** The Open Graph canvas. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

/** Raised when the drawing changes: an app keeps a picture for weeks under its address. */
const DRAWING = "2";

/** The `v` a picture's address carries: new whenever the drawing or what it says is. */
export function pictureVersion(...says: readonly (string | number)[]): string {
  return createHash("sha256").update(JSON.stringify([DRAWING, ...says])).digest("hex").slice(0, 8);
}
