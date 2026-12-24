"use client";

// The one way a running pass reaches the browser: the stored step, polled, so a reload and an open tab read the same row.
import { useEffect, useState } from "react";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import type { PassProgress } from "./progress";

const POLL_MS = 10_000;

interface PassStage {
  stage: OnboardingStage | null;
  /** When that step began, where the pass recorded it. */
  since: string | null;
  /** When the pass itself began, once a poll has said. */
  began: string | null;
  ended: boolean;
}

/** Opens on what the server rendered and keeps up from there; with no step to open on there is no pass, and nothing is asked. */
export function usePassStage(stage: OnboardingStage | null, since: string | null): PassStage {
  const [shown, setShown] = useState<PassStage>({ stage, since, began: null, ended: false });
  const watching = stage !== null;

  useEffect(() => {
    if (!watching) return;
    let live = true;
    const poll = async (): Promise<void> => {
      if (document.hidden) return;
      const response = await fetch("/api/setup/progress");
      if (!response.ok) return;
      const progress = (await response.json()) as PassProgress;
      if (!live) return;
      setShown((last) =>
        progress.running
          ? {
              stage: progress.stage,
              since: (progress.enteredAt as Readonly<Record<string, string | undefined>>)[progress.stage] ?? null,
              // ISO instants sort as text, so the first is when the pass began.
              began: Object.values(progress.enteredAt).sort()[0] ?? null,
              ended: false,
            }
          : { ...last, ended: true }
      );
    };
    const ask = (): void => void poll().catch(() => undefined);
    // Asked at once too: a founder can reach this line minutes after the page was rendered.
    ask();
    const timer = setInterval(ask, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [watching]);

  return shown;
}
