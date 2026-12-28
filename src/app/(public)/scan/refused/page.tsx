// A press refused without JavaScript lands here, rendered per request: `/` is
// served static, so it cannot read the refusal on the server. With `?domain=`
// it draws that domain's refusal or cooldown card; with `?problem=` the
// landing and its line. The address shadows no report, because `refused` is no domain.
import type React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { readCurrentReport } from "@/lib/scan/report";
import { flowOpen } from "@/lib/free-page/turn";
import LandingPage, { metadata as landing } from "../../page";
import { noReportArm } from "./no-report";
import { fixtureStateFor } from "../[domain]/_fixture/states";
import { AddressView } from "../[domain]/_address/view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { ...landing, robots: { index: false, follow: false } };

type Query = { problem?: string | string[]; value?: string | string[]; domain?: string | string[] };

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function RefusedScan(p: { searchParams: Promise<Query> }): Promise<React.JSX.Element> {
  const query = await p.searchParams;
  if (flowOpen()) redirect("/first-page");
  const parsed = parseDomain(one(query.domain) ?? "");
  if (!parsed.ok) return <LandingPage searchParams={{ problem: one(query.problem), value: one(query.value) }} />;
  // Asks admission only (it claims nothing); a domain that may scan, is scanning or has a report goes to its address.
  const arm = fixtureStateFor(parsed.domain) ?? (await noReportArm({ domain: parsed.domain, network: networkKeyOf(await headers()), now: new Date() }));
  if (arm.kind !== "refused" && arm.kind !== "cooldown") redirect(`/scan/${parsed.domain}`);
  // A report that cannot be read is no report here: the card offers the library instead.
  const hasReport = fixtureStateFor(parsed.domain) === null && (await readCurrentReport(parsed.domain).catch(() => null)) !== null;
  return <AddressView state={arm} hasReport={hasReport} />;
}
