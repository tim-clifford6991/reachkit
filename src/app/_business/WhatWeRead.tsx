// SPEC §4 — the other markets a site declares, for the app's settings.
import type React from "react";
import { fill, type Words } from "@/lib/presentation/copy/fill";

/** In the app: the other markets the site declares, where it declares any. */
export function AlsoServesNote(p: { n: number | undefined; words: Words<"app.locale.also-serves.one" | "app.locale.also-serves"> }): React.JSX.Element | null {
  const n = p.n ?? 0;
  if (n === 0) return null;
  return (
    <p className="text-sm text-base-content/70" data-testid="also-serves">
      {n === 1 ? p.words["app.locale.also-serves.one"] : fill(p.words["app.locale.also-serves"], { n: String(n) })}
    </p>
  );
}
