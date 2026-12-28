// SPEC §2 *The free first page*, step 2: the email address, while the website is being read.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Mail } from "lucide-react";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { EXAMPLE_DOMAIN, isExample } from "@/lib/free-page/example";
import { fullDay } from "@/lib/free-page/day";
import { flowOnly } from "@/lib/free-page/switch";
import { visitOf } from "@/lib/free-page/store";
import { formatMailDay } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { publicMetadata } from "../../_seo/metadata";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { sendEmailAddress } from "../actions";
import { NoSale, StepCard } from "../Card";
import { OneField } from "../OneField";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return publicMetadata({ seo: PUBLIC_ROUTE_SEO.firstPageEmail, path: "/first-page/email" });
}

export default async function EmailPage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const query = await p.searchParams, example = isExample(query.example);
  const visit = example ? { id: "example", domain: EXAMPLE_DOMAIN } : typeof query.visit === "string" ? await visitOf(query.visit) : null;
  if (!example) await flowOnly(visit?.domain);
  if (visit === null) redirect("/first-page");
  if (query.said === "mailbox") {
    const again = <Link href={`/first-page/email?visit=${visit.id}`} className="btn btn-soft btn-primary">{copy("flow.another-email")}</Link>;
    return <NoSale><QuietPage icon={Mail} heading={copy("flow.mailbox.title")} lines={[copy("flow.mailbox.line"), copy("flow.mailbox.look")]} actions={again} testId="flow-mailbox" /></NoSale>;
  }
  const full = example ? (query.example === "full" ? { day: "2027-01-05" } : null) : await fullDay(visit, new Date());
  return (
    <StepCard testId="flow-email">
      <p className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm">
        <span className="font-mono break-all">{visit.domain}</span>
        <Link href={`/first-page?visit=${visit.id}`} className="link link-primary">{copy("flow.email.change")}</Link>
      </p>
      {full === null ? null : <p className="alert alert-info alert-soft">{full.day === null ? copy("flow.email.full.undated") : copy("flow.email.full", { day: formatMailDay(full.day) })}</p>}
      <OneField
        action={sendEmailAddress.bind(null, visit.id)}
        label={copy("flow.email.title")}
        heading
        button={copy("flow.email.button")}
        field={{ name: "email", placeholder: copy("flow.email.placeholder"), type: "email", inputMode: "email", autoComplete: "email", maxLength: 320 }}
      />
      {full === null ? <p>{copy("flow.email.under")}</p> : null}
      <p className="text-base-content/70 text-sm">{copy("flow.email.small")}</p>
    </StepCard>
  );
}
