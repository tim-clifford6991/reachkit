// The side panel's one status line while a pass runs: the heading, then the
// current step and when it started. It refreshes the route when the pass
// ends, so the server can draw the end line in its place.

"use client";

import type React from "react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatTime } from "./format";
import { useWritable } from "./writable";
import { fill } from "@/lib/presentation/copy/fill";
import type { PassWords } from "./words";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import { ROW_COPY_KEY, rowOf } from "@/app/(account)/setup/_setup/stages";
import { usePassStage } from "@/app/(account)/setup/_setup/usePassStage";

// Not mounted where nothing may be written: there it would poll endpoints that refuse and show a pass long ended.
export function OnboardingPanel(p: Parameters<typeof Progress>[0]): React.JSX.Element | null {
  return useWritable() ? <Progress {...p} /> : null;
}

function Progress(p: {
  heading: string;
  stage: OnboardingStage;
  /** When the current step began, as the server read it. */
  since: string | null;
  timeZone: string;
  words: PassWords;
}): React.JSX.Element {
  const router = useRouter();
  const pass = usePassStage(p.stage, p.since);
  // Keyed on the whole answer, so each poll after the end asks again until the server draws it.
  useEffect(() => {
    if (pass.ended) router.refresh();
  }, [pass, router]);

  const row = pass.stage === null ? null : rowOf(pass.stage);
  const step = row === null ? "" : p.words[ROW_COPY_KEY[row]];
  return (
    <div
      role="status"
      aria-live="polite"
      className="alert items-start mt-4 text-sm lg:mt-0"
      data-testid="shell-onboarding"
      data-stage={pass.stage}
    >
      {/* Two children, as the end line has, so the alert's grid gives the words the width. */}
      <span className="status status-primary mt-1.5 shrink-0" aria-hidden />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{p.heading}</span>
        <span className="text-xs text-base-content/70 wrap-break-word" data-testid="shell-onboarding-step">
          {pass.since === null
            ? step
            : fill(p.words["setup.pass.started"], { step, time: formatTime(new Date(pass.since), p.timeZone) })}
        </span>
      </span>
    </div>
  );
}
