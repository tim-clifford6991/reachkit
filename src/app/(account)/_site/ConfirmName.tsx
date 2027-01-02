// SPEC §3 — what only the customer can do for a bought name: press the link in the registrar's mail. Said on Overview while it is open, and while the name is switched off for it.
import type React from "react";
import { CircleAlert, MailWarning } from "lucide-react";
import { WriteTo } from "@/app/(public)/website-setup/WriteTo";
import type { NameToConfirm } from "@/lib/account/billing";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { formatDate } from "@/lib/presentation/format";

/** `live`: whether the homepage was ever up, so a website that never was is not called offline. */
export function ConfirmName({ ask, live }: { ask: NameToConfirm; live: boolean }): React.JSX.Element {
  const w = wordsOf(["overview.confirm.missing", "overview.hold.missing", "chrome.footer.contact.address"]);
  const offline = ask.at === "offline", { name, email } = ask, Icon = offline ? CircleAlert : MailWarning;
  const lines = offline
    ? [copy("overview.hold.line", { name }), email === null ? copy("overview.hold.confirmed", { name }) : copy("overview.hold.how", { name, email })]
    : [copy("overview.confirm.line", { email: ask.email, date: formatDate(ask.by, "UTC") }), copy("overview.confirm.why")];
  return (
    <section className={`card border min-w-0 bg-base-100 ${offline ? "border-error" : "border-warning"}`} data-testid={`overview-name-${ask.at}`}>
      <div className="card-body min-w-0 flex-row gap-3 p-4 sm:p-5">
        <Icon size={20} strokeWidth={1.75} aria-hidden className={`mt-0.5 shrink-0 ${offline ? "text-error" : "text-warning"}`} />
        <div className="flex min-w-0 flex-1 flex-col gap-2 wrap-anywhere">
          <h2 className="text-lg font-bold">{copy(!offline ? "overview.confirm.title" : live ? "overview.hold.title" : "overview.hold.title.name", { name })}</h2>
          {lines.map((line) => <p key={line}>{line}</p>)}
          {email === null ? null : <p className="text-sm"><WriteTo line={w[offline ? "overview.hold.missing" : "overview.confirm.missing"]} address={w["chrome.footer.contact.address"]} /></p>}
          <p className="text-sm text-base-content/70">{copy(offline ? "overview.hold.pages" : "overview.confirm.pressed", { name })}</p>
        </div>
      </div>
    </section>
  );
}
