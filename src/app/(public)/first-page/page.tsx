// SPEC §2 *The free first page*, step 1: the website. It is stored the moment it is sent.
import type React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CircleOff } from "lucide-react";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { isExample } from "@/lib/free-page/example";
import { flowOnly } from "@/lib/free-page/switch";
import { visitOf } from "@/lib/free-page/store";
import { copy } from "@/lib/presentation/copy";
import { env } from "@/lib/config/env";
import { publicMetadata } from "../_seo/metadata";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { sendWebsite } from "./actions";
import { NoSale, StepCard } from "./Card";
import { OneField } from "./OneField";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return publicMetadata({ seo: PUBLIC_ROUTE_SEO.firstPageSite, path: "/first-page" });
}

/** The page of ours the visitor came from, as a path; another site's address is not kept. */
async function cameFrom(): Promise<string> {
  try {
    const from = new URL((await headers()).get("referer") ?? "");
    return from.origin === new URL(env.NEXT_PUBLIC_APP_URL).origin && !from.pathname.startsWith("/first-page") ? from.pathname : "";
  } catch {
    return "";
  }
}

export default async function WebsitePage(p: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const query = await p.searchParams;
  // *Change* on the next step leads back here with the website still in its field, and with what the visit was tagged with.
  const visit = typeof query.visit === "string" ? await visitOf(query.visit) : null;
  const website = visit?.domain ?? (typeof query.website === "string" ? query.website.slice(0, 300) : "");
  if (!isExample(query.example)) await flowOnly(website);
  if (query.said === "none") {
    const actions = (
      <>
        <Link href="/signin" className="btn btn-primary">{copy("flow.none.sign-in")}</Link>
        <Link href="/first-page" className="btn btn-ghost">{copy("flow.another-site")}</Link>
      </>
    );
    return <NoSale><QuietPage icon={CircleOff} heading={copy("flow.none.title")} lines={[copy("flow.none.line")]} actions={actions} testId="flow-none" /></NoSale>;
  }
  return (
    <StepCard testId="flow-site">
      <h1 className="text-3xl font-bold text-balance">{copy("flow.site.title")}</h1>
      <p className="text-base-content/70">{copy("flow.site.lead")}</p>
      <OneField
        action={sendWebsite}
        label={copy("flow.site.label")}
        button={copy("flow.site.button")}
        field={{ name: "website", value: website, placeholder: copy("setup.address.placeholder"), type: "text", inputMode: "url", autoComplete: "url", maxLength: 300 }}
        hidden={{ ref: visit?.ref ?? (typeof query.ref === "string" ? query.ref.slice(0, 40) : ""), from: visit?.cameFrom ?? (await cameFrom()) }}
      />
      <p className="text-base-content/70 text-sm">{copy("flow.site.under")}</p>
    </StepCard>
  );
}
