// SPEC §5 — how far a customer's website is, from the record of its name, in setup and on Overview until the homepage is live.
import type React from "react";
import Link from "next/link";
import { FileText, Globe, House } from "lucide-react";
import { WriteTo } from "@/app/(public)/website-setup/WriteTo";
import type { NameStand } from "@/lib/account/billing";
import { euros } from "@/lib/account/offer/launch";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { formatDate } from "@/lib/presentation/format";
import { OWNER_PATH } from "../setup/gate";
import { AskAgain } from "./AskAgain";
import { LostName } from "./LostName";

const STATE = { done: "badge-success", now: "badge-primary", next: "badge-ghost" } as const;
const LIGHT = "text-sm text-base-content/70 wrap-anywhere";

const lostWords = () =>
  wordsOf([
    "chrome.footer.contact.address", "overview.site.lost.another", "overview.site.lost.another.line", "overview.site.lost.another.none", "overview.site.lost.another.check", "overview.site.lost.another.action", "overview.site.lost.another.saved",
    "overview.site.lost.refund", "overview.site.lost.refund.ask", "overview.site.lost.refund.action", "overview.site.lost.refund.keep", "overview.site.lost.refund.asked", "overview.site.lost.failed",
    "site.name.price", "site.name.price.two", "site.name.limit", "site.name.unread",
  ]);
export type LostWords = ReturnType<typeof lostWords>;

/** `below`: the screen has a heading of its own. */
export function Card(p: { below?: true; title: string; testId: string; children: React.ReactNode }): React.JSX.Element {
  const Title = p.below === true ? "h2" : "h1";
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid={p.testId}>
      <div className="card-body min-w-0 gap-3 p-4 sm:p-5">
        <Title className="text-(length:--h3)">{p.title}</Title>
        {p.children}
      </div>
    </section>
  );
}

function Row(p: { icon: typeof Globe; state: keyof typeof STATE; title: string; line: string }): React.JSX.Element {
  return (
    <li className="flex min-w-0 items-start gap-3 py-3">
      <p.icon size={20} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <strong className="wrap-anywhere">{p.title}</strong>
        <span className={LIGHT}>{p.line}</span>
      </span>
      <span className={`badge badge-soft shrink-0 ${STATE[p.state]}`}>{copy(`overview.site.${p.state}`)}</span>
    </li>
  );
}

/** `null` for a homepage whose name was agreed outside the checkout: its record says nothing of how far it is. */
export function SiteProgress({ stand }: { stand: NameStand | null }): React.JSX.Element {
  const w = wordsOf(["overview.site.help", "chrome.footer.contact.address"]);
  const help = <p className={LIGHT}><WriteTo line={w["overview.site.help"]} address={w["chrome.footer.contact.address"]} /></p>;
  if (stand?.at === "asked") {
    return (
      <Card title={copy("overview.site.unfinished.title")} testId="overview-site-unfinished">
        <p className="wrap-anywhere">{copy(stand.refused === null ? "overview.site.unfinished.line" : "overview.site.unfinished.refused", { name: stand.name })}</p>
        <Link href={OWNER_PATH} className="btn btn-primary min-h-11 w-full sm:w-fit">{copy("overview.site.unfinished.action")}</Link>
        {help}
      </Card>
    );
  }
  if (stand?.at === "lost") {
    return (
      <Card title={copy("overview.site.lost.title")} testId="overview-site-lost">
        <LostName price={euros(stand.back)} words={lostWords()}>
          <p className="wrap-anywhere">{copy(`overview.site.lost.${stand.because}`, { name: stand.name })} {copy("overview.site.lost.choice", { price: euros(stand.back) })}</p>
          <p>{copy("mail.site.lost.by", { date: formatDate(stand.by, "UTC") })}</p>
        </LostName>
        {help}
      </Card>
    );
  }
  if (stand?.at === "back") {
    return (
      <Card title={copy("overview.site.lost.title")} testId="overview-site-back">
        <p>{copy(stand.refunded ? "overview.site.lost.refund.done" : "overview.site.lost.refund.asked", { price: euros(stand.back) })}</p>
        {help}
      </Card>
    );
  }
  if (stand?.at === "paying") {
    return (
      <Card title={copy("overview.site.title")} testId="overview-site-paying">
        <p role="status">{copy("setup.owner.paying")}</p>
        <AskAgain />
        {help}
      </Card>
    );
  }
  const named = stand?.at === "registered" ? stand : null;
  return (
    <Card title={copy("overview.site.title")} testId="overview-site-waiting">
      <p className={LIGHT}>{copy("overview.site.line")}</p>
      {stand === null ? null : (
        <>
          <ol className="divide-base-300 flex min-w-0 flex-col divide-y">
            {named === null ? (
              <Row icon={Globe} state="now" title={copy("overview.site.name.now", { name: stand.name })} line={copy("overview.site.name.now.line")} />
            ) : (
              <Row icon={Globe} state="done" title={copy("overview.site.name.done", { name: named.name })} line={copy("overview.site.name.done.line", { date: formatDate(named.until, "UTC") })} />
            )}
            <Row icon={House} state={named === null ? "next" : "now"} title={copy("overview.site.home")} line={copy("overview.site.home.line")} />
            <Row icon={FileText} state="next" title={copy("overview.site.pages")} line={copy("overview.site.pages.line")} />
          </ol>
          {/* Once registered, the notice above asks for the mail, and only while it is not confirmed. */}
          {named === null ? <p className="text-sm">{copy("overview.site.turn")}</p> : null}
        </>
      )}
      {help}
    </Card>
  );
}
