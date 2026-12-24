// SPEC §4, owner R7: Settings' own sub-layout, the heading and the three tabs drawn once for all three routes.
// It declares no `Surface` (the shell owns the screen root). While setup is unfinished only Account opens, so no tabs are drawn.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { unfinishedAccount } from "../_session/account";
import { SettingsTabs } from "./SettingsTabs";
import { tabWords } from "./words";

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const tabs = (await unfinishedAccount()) === null;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="settings">
      {/* 8px to the tabs, as plate F1a draws the head; a wrapper would end the tab bar's stick at its own edge. */}
      <h1 className={tabs ? "-mb-2" : undefined}>{copy("shell.nav.settings")}</h1>
      {tabs ? <SettingsTabs words={tabWords()} /> : null}
      {children}
    </div>
  );
}
