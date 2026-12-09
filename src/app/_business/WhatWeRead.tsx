// SPEC §4 — the other markets a site declares, for the app's settings.
import type React from "react";
import { copy } from "@/lib/presentation/copy";

/** In the app: the other markets the site declares, where it declares any. */
export function AlsoServesNote(p: { n: number | undefined }): React.JSX.Element | null {
  const n = p.n ?? 0;
  if (n === 0) return null;
  return (
    <p className="text-sm text-base-content/70" data-testid="also-serves">
      {n === 1 ? copy("app.locale.also-serves.one") : copy("app.locale.also-serves", { n: String(n) })}
    </p>
  );
}
