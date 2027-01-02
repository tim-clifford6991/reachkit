// SPEC §5 — setup's second screen for a business with no website: who owns the name, then how far the website is, off the name's record.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StartFrame } from "@/app/(public)/website-setup/StartFrame";
import { nameStands } from "@/lib/account/billing";
import { currentAccount } from "@/lib/account/identity";
import { homepageOf } from "@/lib/market/homepage";
import { copy } from "@/lib/presentation/copy";
import { hostedHostFor } from "@/lib/publish/destinations/store";
import { readBusinessEdits } from "@/lib/site-profile/business/edits";
import { paidStart } from "@/lib/site-start";
import { ownerCountries, type OwnerTyped } from "@/lib/site-start/registrant";
import { Surface } from "@/ui/layout";
import { SiteProgress } from "../../_site/SiteProgress";
import { progressOf } from "../_setup/store";
import { BAR, BAR_INNER, BODY, PRIMARY, SETUP_ARMS } from "../frame";
import { APP_PATH, BUSINESS_PATH, SETUP_PATH } from "../gate";
import { ownerWords } from "../words";
import { OwnerForm } from "./OwnerForm";

export const metadata: Metadata = { title: copy("meta.app.setup.title") };

/** What they told us already, to be changed where the owner is somebody else or lives elsewhere. */
async function knownOf(userId: string, siteId: string): Promise<OwnerTyped> {
  const [start, { own }] = await Promise.all([paidStart(userId), readBusinessEdits(siteId)]);
  return { phone: own.phone ?? "", city: (start?.place ?? "").split(",")[0]!.trim(), country: start?.locale.country ?? "" };
}

export default async function OwnerPage(): Promise<React.JSX.Element> {
  const account = await currentAccount();
  if (account === null) redirect("/signin");
  if (account.site === null || !progressOf(account.site).complete) redirect(SETUP_PATH);
  const stand = homepageOf(account.site) === null ? null : await nameStands(account.userId);
  if (stand === null) redirect(homepageOf(account.site) === null ? APP_PATH : BUSINESS_PATH);
  // Overview holds the choice after a lost name, and everything once the homepage is live.
  if (stand.at === "lost" || stand.at === "back" || (await hostedHostFor(account.site.id))?.state === "live") redirect(APP_PATH);
  if (stand.at === "asked") {
    const given = stand.given ?? (await knownOf(account.userId, account.site.id));
    return (
      <StartFrame at={2} account>
        <OwnerForm name={stand.name} email={account.email} given={given} refusedByRegistry={stand.refused} countries={ownerCountries()} words={ownerWords()} />
      </StartFrame>
    );
  }
  return (
    <StartFrame at={stand.at === "paying" ? 2 : 3} account>
      <Surface arms={SETUP_ARMS}>
        <main className={BODY} data-testid="setup-progress">
          <SiteProgress stand={stand} />
        </main>
      </Surface>
      <footer className={BAR}>
        <div className={BAR_INNER}>
          <Link href={APP_PATH} className={`${PRIMARY} ms-auto`}>{copy("overview.site.action")}</Link>
        </div>
      </footer>
    </StartFrame>
  );
}
