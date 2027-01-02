// SPEC §3 — the frame of a website's four steps, before its payment and after: the brand, the way to do it with us, and where they are.
import type React from "react";
import { Check } from "lucide-react";
import { BRAND_ROW, FRAME, HEADER, HEADER_INNER, QUIET, STEP } from "@/app/(account)/setup/frame";
import { SETTINGS_TAB_COPY_KEY, SETTINGS_TAB_HREF } from "@/app/(account)/app/settings/tabs";
import { Brand } from "@/app/_brand/Brand";
import { copy } from "@/lib/presentation/copy";

const STEPS = ["site.step.name", "site.step.payment", "site.step.business", "site.step.homepage"] as const;
const LINK = `link link-hover inline-flex min-h-11 shrink-0 items-center ${QUIET}`;

/** `at` is the step being answered; the payment's own screen is Stripe's page. `account`: signed in, where leaving never requires finishing setup. */
export function StartFrame(p: { at: 0 | 2 | 3; account?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <div data-own-frame data-no-sale className={FRAME}>
      <header className={HEADER}>
        <div className={HEADER_INNER}>
          <div className={BRAND_ROW}>
            <Brand href={p.account === true ? "/app" : "/"} name={copy("chrome.wordmark")} />
            <span className="flex min-w-0 items-center gap-4">
              {p.account === true ? (
                // Its own tab: what was typed is in this one.
                <a href={SETTINGS_TAB_HREF.account} target="_blank" rel="noopener" className={LINK} data-testid="setup-account">
                  {copy(SETTINGS_TAB_COPY_KEY.account)} <span className="sr-only">{copy("draft.live.new-tab")}</span>
                </a>
              ) : null}
              <a href={`mailto:${copy("chrome.footer.contact.address")}`} className={LINK}>{copy("site.help.action")}</a>
            </span>
          </div>
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((step, index) => {
              const done = index < p.at, current = index === p.at;
              return (
                <li key={step} className={STEP} aria-current={current ? "step" : undefined}>
                  <span aria-hidden className={`h-1 w-full rounded-full ${done || current ? "bg-primary" : "bg-base-300"}`} />
                  <span className={`inline-flex items-center gap-1 text-(length:--t-sm) ${current ? "font-bold text-primary" : done ? "font-medium text-success" : "font-medium text-base-content/70"}`}>
                    {done ? <Check aria-hidden strokeWidth={1.75} size={14} /> : null}
                    {copy(step)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </header>
      {p.children}
    </div>
  );
}
