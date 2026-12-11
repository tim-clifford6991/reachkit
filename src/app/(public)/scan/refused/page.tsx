// A press refused without JavaScript lands here, rendered per request: `/` is
// served static, so it cannot read the refusal on the server. With `?domain=`
// it draws that domain's refusal or cooldown card; with `?problem=` the
// landing and its line. The address shadows no report, because `refused` is no domain.
import { connection } from "next/server";
import type React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { readShownReport } from "@/lib/scan/shown-report";
import LandingPage, { metadata as landing } from "../../page";
import { noReportArm } from "./no-report";
import { fixtureStateFor } from "../[domain]/_fixture/states";
import { AddressView } from "../[domain]/_address/view";

// Rendered per request (`connection()` below), so its scripts carry the nonce the middleware's policy names.
export const instant = false;

export const metadata: Metadata = { ...landing, robots: { index: false, follow: false } };

type Query = { problem?: string | string[]; value?: string | string[]; domain?: string | string[] };

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function RefusedScan(p: { searchParams: Promise<Query> }): Promise<React.JSX.Element> {
  await connection();
  const query = await p.searchParams;
  const parsed = parseDomain(one(query.domain) ?? "");
  if (!parsed.ok) return <LandingPage searchParams={{ problem: one(query.problem), value: one(query.value) }} />;
  // Asks admission only (it claims nothing); a domain that may scan, is scanning or has a report goes to its address.
  const arm = fixtureStateFor(parsed.domain) ?? (await noReportArm({ domain: parsed.domain, network: networkKeyOf(await headers()), now: new Date() }));
  if (arm.kind !== "refused" && arm.kind !== "cooldown") redirect(`/scan/${parsed.domain}`);
  // A report that cannot be read is no report here: the card offers the example instead.
  const hasReport = fixtureStateFor(parsed.domain) === null && (await readShownReport(parsed.domain).catch(() => null)) !== null;
  return <AddressView state={arm} hasReport={hasReport} />;
}
