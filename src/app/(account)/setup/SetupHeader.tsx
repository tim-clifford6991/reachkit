// SPEC §5 — setup's header band, as board Setup1 draws it:
// the brand, the two steps as bars over their one-word labels, and the
// pass's status line where one is running. `/setup`, `/setup/connect` and
// the wait before a step all draw this one band. The quiet link beside the
// brand is there because leaving never requires finishing setup.
import type React from "react";
import { Check } from "lucide-react";
import { Brand } from "@/app/_brand/Brand";
import type { Words } from "@/lib/presentation/copy/fill";
import { SETTINGS_TAB_COPY_KEY, SETTINGS_TAB_HREF } from "../app/settings/tabs";
import { BRAND_ROW, HEADER, HEADER_INNER, QUIET, REGION, STEP, STEPS } from "./frame";
import { SETUP_STEPS, type SetupStepId } from "./steps";

const LABEL = {
  site: "setup.step.site",
  publishing: "setup.step.publishing",
} as const;

/** `step` is `null` while the step is not known yet: every bar is drawn, none is current. Left out, setup has one screen and no bar. */
export type HeaderWords = Words<"chrome.wordmark" | "draft.live.new-tab" | typeof SETTINGS_TAB_COPY_KEY.account | (typeof LABEL)[SetupStepId]>;

export function SetupHeader(p: { step?: SetupStepId | null; words: HeaderWords; children?: React.ReactNode }): React.JSX.Element {
  const at = p.step == null ? -1 : SETUP_STEPS.indexOf(p.step);
  return (
    <header className={HEADER}>
      <div className={HEADER_INNER}>
        <div className={BRAND_ROW}>
          <Brand href="/app" name={p.words["chrome.wordmark"]} />
          {/* Its own tab: what was typed is in this one. */}
          <a href={SETTINGS_TAB_HREF.account} target="_blank" rel="noopener" className={`link link-hover inline-flex min-h-11 shrink-0 items-center ${QUIET}`} data-testid="setup-account">
            {p.words[SETTINGS_TAB_COPY_KEY.account]} <span className="sr-only">{p.words["draft.live.new-tab"]}</span>
          </a>
        </div>
        {p.step === undefined ? null : <ol className={STEPS} data-testid="setup-steps" data-current={p.step ?? undefined} data-frame={REGION.steps}>
          {SETUP_STEPS.map((id, index) => {
            const done = index < at;
            const current = index === at;
            return (
              <li
                key={id}
                className={STEP}
                data-state={done ? "done" : current ? "active" : "pending"}
                aria-current={current ? "step" : undefined}
              >
                <span aria-hidden className={`h-1 w-full rounded-full ${done || current ? "bg-primary" : "bg-base-300"}`} />
                <span
                  className={`inline-flex items-center gap-1 text-(length:--t-sm) ${
                    current ? "font-bold text-primary" : done ? "font-medium text-success" : "font-medium text-base-content/70"
                  }`}
                >
                  {done ? <Check aria-hidden strokeWidth={1.75} size={14} /> : null}
                  {p.words[LABEL[id]]}
                </span>
              </li>
            );
          })}
        </ol>}
        {p.children}
      </div>
    </header>
  );
}
