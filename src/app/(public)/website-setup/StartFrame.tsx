// SPEC §3 — the frame of a website's steps before its payment: the brand, the way to do it with us, and the four steps. Setup draws the two after the payment.
import type React from "react";
import { BRAND_ROW, FRAME, HEADER, HEADER_INNER, QUIET, STEP } from "@/app/(account)/setup/frame";
import { Brand } from "@/app/_brand/Brand";
import { copy } from "@/lib/presentation/copy";

const STEPS = ["site.step.name", "site.step.payment", "site.step.business", "site.step.homepage"] as const;

/** Both screens here are the first step: the payment's own is Stripe's page. */
export function StartFrame(p: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div data-own-frame data-no-sale className={FRAME}>
      <header className={HEADER}>
        <div className={HEADER_INNER}>
          <div className={BRAND_ROW}>
            <Brand href="/" name={copy("chrome.wordmark")} />
            <a href={`mailto:${copy("chrome.footer.contact.address")}`} className={`link link-hover inline-flex min-h-11 shrink-0 items-center ${QUIET}`}>{copy("site.help.action")}</a>
          </div>
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((step, index) => (
              <li key={step} className={STEP} aria-current={index === 0 ? "step" : undefined}>
                <span aria-hidden className={`h-1 w-full rounded-full ${index === 0 ? "bg-primary" : "bg-base-300"}`} />
                <span className={`text-(length:--t-sm) ${index === 0 ? "font-bold text-primary" : "font-medium text-base-content/70"}`}>{copy(step)}</span>
              </li>
            ))}
          </ol>
        </div>
      </header>
      {p.children}
    </div>
  );
}
