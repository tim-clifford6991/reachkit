// `docs/SPEC.md §4 Settings has three tabs`: Settings' three tabs, as one tuple.
//
// The tuple is the set and both maps are keyed by it, so a fourth tab is a compile error here rather than a link
// with no address or an address with no name. Your business is `/app/settings` itself, the menu's own link.
import type { CopyKey } from "@/lib/presentation/copy";
import { appPath } from "../_shell/destinations";

export const SETTINGS_TABS = ["business", "pages", "account"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export const SETTINGS_TAB_HREF: Readonly<Record<SettingsTab, string>> = Object.freeze({
  business: "/app/settings",
  pages: "/app/settings/pages",
  account: "/app/settings/account",
});

export const SETTINGS_TAB_COPY_KEY = Object.freeze({
  business: "settings.tab.business",
  pages: "settings.tab.pages",
  account: "settings.account.title",
} as const satisfies Record<SettingsTab, CopyKey>);

/** The anchor each moved card stands under, so a link or a redirect lands on the card, not the tab's top. */
export const SETTINGS_ANCHOR = Object.freeze({
  market: "market",
  competitors: "competitors",
  voice: "voice",
  publishing: "publishing",
  mail: "mail",
  billing: "billing",
} as const);

/** An anchored card's box; its scroll margin clears the tab bar from `lg`, and below it the page's own scroll padding clears both sticky bars. */
export const ANCHORED = "flex min-w-0 flex-col gap-6 lg:scroll-mt-16";

/** Which tab a pathname is on. Business is matched exactly, never by prefix: its address prefixes the others. */
export function settingsTabOf(pathname: string): SettingsTab | undefined {
  const path = appPath(pathname);
  return SETTINGS_TABS.find((tab) => path === SETTINGS_TAB_HREF[tab]);
}
