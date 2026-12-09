// SPEC §4: each tab waits below the shared layout, so the tab bar stays drawn and a click shows this tab's skeleton at once.
import type React from "react";
import { CardSkeleton } from "../../_shell/skeletons";

export default function SettingsLoading(): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="settings-waiting">
      <CardSkeleton testId="settings-panel-skeleton" rows={5} />
    </div>
  );
}
