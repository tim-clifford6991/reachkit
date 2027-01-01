// SPEC §5 — a business's homepage before it is public, at one signed-in address: the page visitors will get, off the same record.
import type React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSetUpAccount } from "@/app/(account)/app/_session/account";
import { HostedHome } from "@/app/(hosted)/hosted-page/[[...slug]]/home";
import { localeTag } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { copy } from "@/lib/presentation/copy";
import { readIn } from "@/lib/presentation/copy/reader";
import { homeIdentity } from "@/lib/publish/destinations/hosted/home";
import { siteLogoSrc } from "@/ui/SiteMark";
import { BUSINESS_PATH } from "../gate";

export const metadata: Metadata = { title: copy("business.home.preview"), robots: { index: false, follow: false } };

export default async function HomepagePreview(): Promise<React.JSX.Element> {
  const { siteId, domain, homepage } = await requireSetUpAccount();
  if (homepage === undefined) redirect(BUSINESS_PATH);
  const [identity, locale] = await Promise.all([homeIdentity({ siteId, domain }), siteLocale(siteId)]);
  readIn(locale.language, localeTag(locale));
  return (
    <div lang={localeTag(locale)} className="min-h-screen bg-base-100">
      <HostedHome business={{ ...identity, domain }} pages={[]} preview={{ logo: siteLogoSrc(domain) }} />
    </div>
  );
}
