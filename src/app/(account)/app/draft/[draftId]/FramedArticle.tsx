// SPEC §7 — the page exactly as its readers get it: the hosted page's own article, drawn off its host for the customer's screen.
import type React from "react";
import { businessOf, HostedArticle } from "@/app/(hosted)/hosted-page/[[...slug]]/article";
import { now } from "@/lib/config/now";
import { draftAsPage, hostedAnswerRow } from "@/lib/publish/destinations/hosted";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { hostedHostFor } from "@/lib/publish/destinations/store";
import { siteLogoSrc } from "@/ui/SiteMark";
import { requireSetUpAccount } from "../../_session/account";
import type { DraftView } from "./model";

export async function FramedArticle({ view }: { view: DraftView }): Promise<React.JSX.Element | null> {
  const { siteId, domain } = await requireSetUpAccount();
  const host = (await hostedHostFor(siteId))?.hostname ?? hostFor({ label: null, domain });
  const [drawn, row] = await Promise.all([
    draftAsPage({
      draftId: view.draftId,
      siteId,
      host,
      address: view.publisher.addressRecorded ? view.publisher.url : null,
      // Dated the day it went live, else the day it is to, else today.
      at: view.live?.since ?? view.doNothing.publishesAt ?? now(),
    }),
    hostedAnswerRow(host),
  ]);
  if (drawn === null) return null;
  // Read in the page's own language, as its readers get it, whatever its site's is now.
  const business = await businessOf({ siteId, domain, host }, drawn.page.locale);
  return (
    <HostedArticle
      framed
      resolved={{ ...drawn, ...row?.links(), canonical: drawn.page.liveUrl, business: { ...business, off: { host, logo: siteLogoSrc(domain) } } }}
    />
  );
}
