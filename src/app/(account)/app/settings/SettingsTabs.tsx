// SPEC §4: the three tabs, drawn once for all three routes. Links, not a widget, so the browser's
// back button moves between them; `aria-current` marks the one open. The bar sticks directly under
// the top bar (SPEC §4). Below `sm` the three are 44px boxes in one row, each as wide as its word
// and never narrower, so all are on screen at 320 with nothing wrapped; from `sm` up they are one
// row that scrolls sideways rather than widen the screen. Where the row scrolls, it alone moves, never the
// page under it, so the current tab is in view on mount, and again once the web font is in, because the faces load with
// `display: swap` and the row is measured in the fallback face first.
"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UNDER_TOP_BAR } from "../_shell/bar";
import {
  SETTINGS_TABS,
  SETTINGS_TAB_COPY_KEY,
  SETTINGS_TAB_HREF,
  settingsTabOf,
} from "./tabs";
import type { TabWords } from "./words";

export function SettingsTabs(p: { words: TabWords }): React.JSX.Element {
  const current = settingsTabOf(usePathname());
  const row = useRef<HTMLElement | null>(null);
  const here = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    const bar = row.current, tab = here.current;
    if (bar === null || tab === null) return;
    const bring = (): void => {
      const [outer, inner] = [bar.getBoundingClientRect(), tab.getBoundingClientRect()];
      bar.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2);
    };
    bring();
    // `in`: jsdom has no `document.fonts`.
    if ("fonts" in document) void document.fonts.ready.then(bring);
  }, [current]);

  return (
    <nav
      ref={row}
      className={`min-w-0 sm:overflow-x-auto ${UNDER_TOP_BAR}`}
      aria-label={p.words["settings.tabs.label"]}
      data-testid="settings-tabs"
    >
      <div className="tabs tabs-border flex-nowrap max-sm:gap-2 sm:w-max">
        {SETTINGS_TABS.map((tab) => {
          const onThisTab = tab === current;
          return (
            <Link
              key={tab}
              ref={onThisTab ? here : undefined}
              href={SETTINGS_TAB_HREF[tab]}
              className={`tab whitespace-nowrap max-sm:h-11 max-sm:flex-auto max-sm:justify-center max-sm:rounded-field max-sm:border max-sm:border-base-300 max-sm:bg-base-100 max-sm:px-2 max-sm:py-1 max-sm:before:hidden ${
                onThisTab ? "tab-active text-primary max-sm:border-primary/30 max-sm:bg-primary/10" : ""
              }`}
              data-testid={`settings-tab-${tab}`}
              aria-current={onThisTab ? "page" : undefined}
            >
              {p.words[SETTINGS_TAB_COPY_KEY[tab]]}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
