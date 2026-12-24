// SPEC §4 (2026-10-08, owner, issue 1339) — below the large breakpoint: the
// top bar, which stays on screen while the page scrolls.
//
// "On a phone the bottom bar is the navigation." There is no side panel
// below `lg` and so no control here that opens one; the 2026-10-07 menu
// button (issue 1322) is gone with the panel it opened. What the panel held
// and a phone still needs is on this bar instead: the brand, the domain, the
// theme control, and the publishing line — REQ-040's "visible from every
// screen", as the one statement `PublishingCard` draws from `lg`.
//
// A daisyUI `navbar` row over one line, in a bar of one fixed height
// (`bar.ts`), because the tab bars stick directly under it.
//
// The brand and the theme control on the first row; the site's mark, the domain and whether
// publishing is on under them, as board Plan draws the bar. The domain can be
// any length and is a value, so it is mono and clamped to one line. While
// publishing is not on, the panel's own sentence says why under the bar.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { Brand } from "@/app/_brand/Brand";
import { SiteMark } from "@/ui/SiteMark";
import { ThemeToggle } from "@/app/_theme/ThemeToggle";
import { themeNames } from "@/app/_theme/names";
import { TOP_BAR } from "./bar";
import { publishingOn, publishingStatement } from "./PublishingCard";
import type { ShellModel } from "./model";

export function TopBar(p: { shell: ShellModel }): React.JSX.Element {
  const on = publishingOn(p.shell);
  return (
    <>
    <header
      className={`border-base-300 bg-base-100 flex min-w-0 flex-col justify-center gap-2 border-b px-4 ${TOP_BAR}`}
      data-testid="shell-top"
    >
      <div className="navbar min-h-0 min-w-0 gap-2 p-0">
        <span className="shrink-0">
          <Brand href="/app" name={copy("chrome.wordmark")} />
        </span>
        <span className="ms-auto">
          <ThemeToggle names={themeNames()} />
        </span>
      </div>
      <p className="flex min-w-0 items-center gap-3 text-xs">
        <span className="flex min-w-0 shrink items-center gap-2">
          <SiteMark domain={p.shell.domain} hasLogo={p.shell.hasLogo} size={20} />
          <span className="num min-w-0 truncate text-base-content/70" title={p.shell.domain}>
            {p.shell.domain}
          </span>
        </span>
        {on ? (
          <span className="flex shrink-0 items-center gap-1.5 font-semibold" data-testid="shell-top-publishing">
            <span className="status status-success shrink-0" aria-hidden />
            {copy("shell.publishing.state.autopilot")}
          </span>
        ) : null}
      </p>
    </header>
    {/* The bar's height is fixed, so the sentence that says why wraps on a line of its own under it. */}
    {on ? null : (
      <p className="border-base-300 bg-base-100 flex min-w-0 items-baseline gap-2 border-b px-4 py-2 text-xs font-semibold lg:hidden" data-testid="shell-top-publishing">
        <span className="status status-warning shrink-0" aria-hidden />
        <span className="min-w-0">{publishingStatement(p.shell).line}</span>
      </p>
    )}
    </>
  );
}
