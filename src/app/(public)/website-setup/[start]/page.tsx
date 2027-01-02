// SPEC §3 — a website's name, and the way to its payment, at the link its start was mailed. Each visit asks the registry again, so no name or price here is old.
// Whoever holds the link sees the names and never the email address.
import type React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { CircleCheck, CircleOff } from "lucide-react";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { priceCentsAt } from "@/lib/account/offer/launch";
import { NAME_ENDINGS, SITE_PRICE_EUR_CENTS } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { takeLimits } from "@/lib/limits";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { networkKeyOf } from "@/lib/scan/admission";
import { namesOf, readStart } from "@/lib/site-start";
import { exampleStart, type NameState } from "@/lib/site-start/example";
import { publicMetadata } from "../../_seo/metadata";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { StartFrame } from "../StartFrame";
import { NameForm } from "./NameForm";

export const dynamic = "force-dynamic";

// The row's pattern, not the address: the id is the link's only secret, so no canonical restates it.
export const metadata: Metadata = publicMetadata({ seo: PUBLIC_ROUTE_SEO.websiteName, path: PUBLIC_ROUTE_SEO.websiteName.route });

const nameWords = () =>
  wordsOf([
    "chrome.footer.contact.address", "site.name.title", "site.name.line", "site.name.list", "site.name.price", "site.name.price.two", "site.name.price.note", "site.name.own",
    "site.name.own.placeholder", "site.name.own.action", "site.name.own.free", "site.name.own.above", "site.name.own.taken", "site.name.own.ending", "site.name.own.dear", "site.name.own.letters",
    "site.name.unsure", "site.name.unsure.line", "site.name.none", "site.name.unread", "site.name.limit", "site.name.today", "site.name.today.parts", "site.name.then",
    "site.name.spelling", "site.name.held", "site.name.action", "site.name.refused.none", "site.name.refused.taken", "site.name.refused.price", "site.name.refused.pages", "site.name.refused.closed", "site.name.refused.account",
    "site.back.unpaid", "site.back.taken", "site.back.paid.action", "offer.checkout.refused", "offer.checkout.refused.limit",
  ]);
export type NameWords = ReturnType<typeof nameWords>;

async function stateOf(id: string): Promise<NameState | "ended" | "paid"> {
  const example = exampleStart(id);
  if (example !== undefined) return example;
  const start = await readStart(id, now());
  if (start === null) return "ended";
  if (start.paid) return "paid";
  const none = { names: [], chosen: start.chosen, back: null };
  if (!(await takeLimits("name_search", { network: networkKeyOf(await headers()) }))) return { ...none, said: "limit" };
  try {
    return { ...(await namesOf(start)), chosen: start.chosen, said: null };
  } catch (error) {
    console.warn(JSON.stringify({ event: "name_search_failed", detail: String(error) }));
    return { ...none, said: "unread" };
  }
}

const ENDS = {
  ended: { icon: CircleOff, heading: "site.start.title", line: "site.back.ended", action: "site.back.ended.action", href: "/website-setup/start" },
  paid: { icon: CircleCheck, heading: "signin.heading.paid", line: "site.back.paid", action: "site.back.paid.action", href: "/signin" },
} as const;

export default async function NamePage(p: { params: Promise<{ start: string }> }): Promise<React.JSX.Element> {
  const { start } = await p.params, state = await stateOf(start);
  if (typeof state === "string") {
    const end = ENDS[state];
    return (
      <div data-no-sale className="contents">
        <QuietPage icon={end.icon} tone={state === "paid" ? "ok" : "plain"} heading={copy(end.heading)} lines={[copy(end.line)]} actions={<a href={end.href} className="btn btn-primary">{copy(end.action)}</a>} testId={`website-name-${state}`} />
      </div>
    );
  }
  return (
    <StartFrame at={0}>
      <NameForm id={start} state={state} pagesCents={priceCentsAt(now())} siteCents={SITE_PRICE_EUR_CENTS} endings={NAME_ENDINGS.map((each) => `.${each}`).join(", ")} words={nameWords()} />
    </StartFrame>
  );
}
