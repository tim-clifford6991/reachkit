// The pass's current step, on Connect: the step the server rendered, then each newer one.
// It names a step and when the pass began, never how long is left.
"use client";

import type React from "react";
import { useSyncExternalStore } from "react";
import { fill } from "@/lib/presentation/copy/fill";
import type { PassWords } from "../app/_shell/words";
import { ROW_COPY_KEY, rowOf } from "./_setup/stages";
import { usePassStage } from "./_setup/usePassStage";
import type { OnboardingStage } from "@/lib/scan/deep/progress";

const TIME_LOCALE = "en-US";
const subscribeNever = () => () => {};

export function PassStatusLine(p: {
  /** The step the server knew when it rendered. `null` where the pass is
   *  not running — the line is then not drawn at all rather than drawn
   *  empty. */
  stage: OnboardingStage | null;
  /** When the pass began, as the server knew it; a pass started since is told by the poll. */
  startedAt: string | null;
  words: PassWords;
}): React.JSX.Element | null {
  // The reader's clock is known once the browser runs; until then the line names the step alone.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  const { stage, ended, began } = usePassStage(p.stage, null);
  const row = stage === null || ended ? null : rowOf(stage);
  if (row === null) return null;
  const at = began ?? p.startedAt;
  const started = inBrowser && at !== null ? new Intl.DateTimeFormat(TIME_LOCALE, { hour: "numeric", minute: "2-digit" }).format(Date.parse(at)) : null;

  return (
    <p
      className="flex min-w-0 items-center gap-2 text-sm text-base-content/70"
      data-testid="setup-pass-status"
      data-stage={stage}
      // A line that changes under the reader without being announced is a
      // line a screen reader never hears change.
      aria-live="polite"
    >
      {/* A still dot, not a loading loop: the calm layer spends its one loop on *Live* and *Your
          review*, and the words already say the pass is under way. */}
      <span className="status status-primary shrink-0" aria-hidden />
      {started === null
        ? p.words[ROW_COPY_KEY[row]]
        : fill(p.words["setup.pass.started"], { step: p.words[ROW_COPY_KEY[row]], time: started })}
    </p>
  );
}
