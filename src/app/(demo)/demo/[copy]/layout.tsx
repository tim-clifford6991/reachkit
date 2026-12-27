// SPEC §4 — the live demo: ReachKit's own account drawn in the /app frame from a stored copy, so a visitor costs no read.
import type React from "react";
import type { Metadata } from "next";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { turned } from "@/lib/free-page/turn";
import { copy } from "@/lib/presentation/copy";
import { now } from "@/lib/config/now";
import { SCAN_LOOK } from "@/app/(public)/_landing/sections";
import ReachKitDocument from "@/app/_root/document";
import { Frame } from "@/app/(account)/app/_shell/Frame";
import { readingShell } from "@/app/(account)/app/_shell/slots";
import { formatCount, formatShortDay } from "@/app/(account)/app/_shell/format";
import { ReadOnly } from "@/app/(account)/app/_shell/writable";
import { enterDemo, requireSetUpAccount } from "@/app/(account)/app/_session/account";
import { readTiles } from "@/app/(account)/app/_overview/tiles-provider";
import { taggedForHosted } from "@/lib/publish/destinations/hosted";
import { addDays } from "@/lib/scan/weekly/week";
import { demoOrigins } from "@/app/_root/csp";
import { THEME_STORAGE_KEY } from "@/app/_theme/theme";

// Framed in the landing's hero: a click adds no entry to the landing's history, a link that leaves `/app` opens in the
// top window, and the theme follows the landing's (`?theme=`, then each change it posts from the app origin only).
// The path is tested as a string: this template literal would drop the backslashes a regex literal needs.
const FRAMED = `if(self!==top){var d=document.documentElement,h=history;d.setAttribute("data-framed","");h.pushState=h.replaceState.bind(h);
function t(v){if(v!=="light"&&v!=="dark"&&v!=="system")return;if(v==="system")d.removeAttribute("data-theme");else d.setAttribute("data-theme",v);try{localStorage.setItem(${JSON.stringify(THEME_STORAGE_KEY)},v)}catch(e){}}
t(new URLSearchParams(location.search).get("theme"));addEventListener("message",function(e){if(e.origin===${JSON.stringify(demoOrigins()?.app ?? "")})t(e.data)});
addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a||a.target)return;var u=new URL(a.href),p=u.pathname;if(u.origin!==location.origin||(p!=="/app"&&p.indexOf("/app/")!==0))a.target="_top"},true)}`;

export const metadata: Metadata = { title: copy("chrome.wordmark"), robots: { index: false } };

// One day, and cleared when one of the site's own pages goes live or comes down (`taggedForHosted`). Longer than the global `expireTime`, so no stale window is sent: a GET after the day waits for its render,
// and `scripts/warm-demo.sh` therefore refreshes one address after another, never all at once.
export const dynamic = "force-static";
export const revalidate = 86400;

// No copy at build: each page renders on its first request, so a deploy never waits on the live database.
export function generateStaticParams(): { copy: string }[] {
  return [];
}

/** What changed on the site since it began, from the tiles' own figures: its first page, and Google's count at the earliest check the tile draws. */
function growth(tiles: NonNullable<Awaited<ReturnType<typeof readTiles>>>, timeZone: string): string[] {
  const [pages, google] = [tiles.tiles.find((tile) => tile.key === "pages"), tiles.tiles.find((tile) => tile.key === "google")];
  if (tiles.firstLive === null || !pages?.n) return [];
  const live = copy("demo.bar.pages", { first: formatShortDay(tiles.firstLive, timeZone), n: formatCount(pages.n) });
  const series = google?.series ?? [];
  const from = series.findIndex((week) => week.read);
  if (google?.shown?.kind !== "shown" || from === -1 || from === series.length - 1) return [live];
  const date = formatShortDay(new Date(`${addDays(tiles.week, -7 * (series.length - 1 - from))}T12:00:00Z`), "UTC");
  return [live, copy("demo.bar.shown", { now: formatCount(google.shown.n), date, then: formatCount(series[from]!.value) })];
}

export default async function DemoLayout({ children }: { children: React.ReactNode }): Promise<React.JSX.Element> {
  enterDemo();
  const { siteId, timeZone } = await requireSetUpAccount();
  const [tiles] = await Promise.all([readTiles(), taggedForHosted({ siteId })]);
  const since = tiles === null ? [] : growth(tiles, timeZone);
  const asOf = formatShortDay(now(), timeZone);

  return (
    <ReachKitDocument>
      <script dangerouslySetInnerHTML={{ __html: FRAMED }} />
      <NuqsAdapter>
        <ReadOnly>
          <Frame nonce={undefined} shell={readingShell()}>
            <div className="alert alert-vertical sm:alert-horizontal text-sm" data-testid="demo-bar">
              <div>
                <p className="font-semibold">{copy("demo.bar.label")}</p>
                <p className="sm:hidden">{copy("demo.bar.line.short", { asOf })}</p>
                <p className="max-sm:hidden">{copy("demo.bar.line", { asOf })}</p>
                {since.map((line) => <p key={line} data-testid="demo-since">{line}</p>)}
              </div>
              <a href="/scan" className={`${SCAN_LOOK} whitespace-nowrap in-data-framed:hidden`}>
                {turned("landing.submit.label")}
              </a>
            </div>
            {children}
          </Frame>
        </ReadOnly>
      </NuqsAdapter>
    </ReachKitDocument>
  );
}
