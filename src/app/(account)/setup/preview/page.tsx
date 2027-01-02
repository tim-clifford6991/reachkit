// SPEC §5 — a business's homepage before it is public, at one signed-in address: the page visitors will get, off the same
// record, over a bar of ours that puts it live.
import type React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Needs, needsTitle } from "@/app/(account)/_site/HomeStep";
import { requireSetUpAccount } from "@/app/(account)/app/_session/account";
import { HostedHome } from "@/app/(hosted)/hosted-page/[[...slug]]/home";
import { nameStands } from "@/lib/account/billing";
import { localeTag } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { copy } from "@/lib/presentation/copy";
import { readIn } from "@/lib/presentation/copy/reader";
import { homeIdentity } from "@/lib/publish/destinations/hosted/home";
import { homeStands, type HomeStand } from "@/lib/site-start/going-live";
import { siteLogoSrc } from "@/ui/SiteMark";
import { BAR } from "../frame";
import { APP_PATH, BUSINESS_PATH } from "../gate";
import { PutLive } from "./PutLive";

export const metadata: Metadata = { title: copy("business.home.preview"), robots: { index: false, follow: false } };

export default async function HomepagePreview(): Promise<React.JSX.Element> {
  const { userId, siteId, domain, homepage } = await requireSetUpAccount();
  const stand = homepage === undefined ? null : await homeStands(siteId);
  if (stand === null) redirect(BUSINESS_PATH);
  const [identity, locale] = await Promise.all([homeIdentity({ siteId, domain }), siteLocale(siteId)]);
  readIn(locale.language, localeTag(locale));
  return (
    <div className="grid min-h-svh grid-cols-1 grid-rows-[1fr_auto]">
      {/* What holds the focus stops clear of the bar at the foot. */}
      <div lang={localeTag(locale)} className="min-w-0 bg-base-100 [&_:is(a,summary)]:scroll-mb-56">
        <HostedHome business={{ ...identity, domain }} pages={[]} preview={{ logo: siteLogoSrc(domain) }} />
      </div>
      <section aria-labelledby="preview-bar" className={BAR} data-testid="preview-bar">
        <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <Bar stand={stand} userId={userId} />
        </div>
      </section>
    </div>
  );
}

const Said = (p: { title: string; line?: string }): React.JSX.Element => (
  <div className="min-w-0 sm:flex-1">
    <p id="preview-bar" className="font-semibold">{p.title}</p>
    {p.line === undefined ? null : <p className="text-sm text-base-content/70 wrap-anywhere">{p.line}</p>}
  </div>
);

const Change = (): React.JSX.Element => <Link href={BUSINESS_PATH} className="btn btn-outline min-h-11 max-sm:grow">{copy("setup.preview.change")}</Link>;

async function Bar({ stand, userId }: { stand: HomeStand; userId: string }): Promise<React.JSX.Element> {
  switch (stand.at) {
    case "ready":
      return (
        <>
          <Said title={copy("setup.preview.only-you")} line={copy("setup.preview.after")} />
          <div className="flex min-w-0 flex-wrap items-start gap-2">
            <PutLive action={copy("setup.preview.action")} refused={copy("setup.preview.refused")} />
            <Change />
          </div>
        </>
      );
    case "needs":
      return (
        <>
          <Said title={needsTitle(stand.needs)} line={copy("setup.preview.only-you")} />
          <div className="flex min-w-0 flex-col gap-2 text-sm"><Needs needs={stand.needs} /></div>
        </>
      );
    case "going":
      return <><Said title={copy("overview.home.going.title")} line={copy("overview.home.going.line", { host: stand.name })} /><Change /></>;
    case "live":
      return (
        <>
          <Said title={copy("overview.home.live.title")} />
          <a href={`https://${stand.name}/`} target="_blank" rel="noreferrer" className="btn btn-primary min-h-11 max-sm:w-full">{copy("business.home.open")}</a>
          <Change />
        </>
      );
    case "unnamed":
      return <Unnamed userId={userId} />;
  }
}

/** It can be read before its name is registered, and says what it waits for. What only the customer can settle about the name is on Overview. */
async function Unnamed({ userId }: { userId: string }): Promise<React.JSX.Element> {
  const name = await nameStands(userId), settle = name?.at === "asked" || name?.at === "lost" || name?.at === "back";
  const line = name === null ? undefined : !settle ? copy("setup.preview.waits", { name: name.name }) : name.at === "asked" ? copy("overview.site.unfinished.line", { name: name.name }) : copy("overview.site.lost.title");
  return (
    <>
      <Said title={copy("setup.preview.only-you")} {...(line === undefined ? {} : { line })} />
      {settle ? <Link href={APP_PATH} className="btn btn-primary min-h-11 max-sm:w-full">{copy("overview.site.action")}</Link> : null}
      <Change />
    </>
  );
}
