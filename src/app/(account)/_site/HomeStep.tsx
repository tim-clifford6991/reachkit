// SPEC §5 — a homepage from the day it can be read to the day it is live, as Overview says it.
import type React from "react";
import Link from "next/link";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { formatShortDay } from "@/lib/presentation/format";
import type { HomeNeed, HomeStand } from "@/lib/site-start/going-live";
import { BUSINESS_PATH, PREVIEW_PATH } from "../setup/gate";
import { Card } from "./SiteProgress";

const ACTION = "btn btn-primary min-h-11 w-full sm:w-fit";

export const needsTitle = (needs: readonly HomeNeed[]): string => copy(needs.length > 1 ? "setup.preview.needs.title.two" : "setup.preview.needs.title");

/** What the homepage still needs, and the press that opens the first one's field. */
export function Needs({ needs }: { needs: readonly HomeNeed[] }): React.JSX.Element {
  return (
    <>
      {needs.map((need) => <p key={need}>{copy(`setup.preview.needs.${need}`)}</p>)}
      <Link href={`${BUSINESS_PATH}?add=${needs[0]}`} className={ACTION}>{copy("setup.preview.needs.action")}</Link>
    </>
  );
}

export function HomeStep({ stand }: { stand: Exclude<HomeStand, { at: "unnamed" }> }): React.JSX.Element {
  if (stand.at === "needs") return <Card title={needsTitle(stand.needs)} testId="overview-home-needs"><Needs needs={stand.needs} /></Card>;
  if (stand.at !== "ready") {
    return <Card title={copy("overview.home.going.title")} testId="overview-home-going"><p className="wrap-anywhere">{copy("overview.home.going.line", { host: stand.name })}</p></Card>;
  }
  return (
    <Card title={copy("overview.home.ready.title")} testId="overview-home-ready">
      <p>{copy("overview.home.ready.line")} {copy("overview.home.ready.pages")}</p>
      <Link href={PREVIEW_PATH} className={ACTION}>{copy("overview.home.ready.action")}</Link>
    </Card>
  );
}

/** Its address, as a link now that it answers, and the day of the first page on it. `writing`: the card below says that page is being written. */
export async function HomeLive(p: { siteId: string; host: string; writing: boolean; timeZone: string; now: Date }): Promise<React.JSX.Element> {
  const { firstWaiting } = await import("@/lib/publish/publishable/first");
  const first = await firstWaiting(p.siteId, p.now).catch(() => null);
  const [before, after] = wordsOf(["overview.home.live.line"])["overview.home.live.line"].split("{host}");
  return (
    <Card below title={copy("overview.home.live.title")} testId="overview-home-live">
      <p>
        {before}
        <a className="link link-primary wrap-anywhere" href={`https://${p.host}/`} target="_blank" rel="noreferrer">{p.host}</a>
        {after}
      </p>
      {first !== null ? <p>{copy("overview.home.live.next", { day: formatShortDay(first.at, p.timeZone) })}</p> : p.writing ? null : <p>{copy("overview.home.live.next.no_day")}</p>}
    </Card>
  );
}
