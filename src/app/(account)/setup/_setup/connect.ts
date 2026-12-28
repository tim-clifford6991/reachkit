// SPEC §5 — "The DNS record is its own step after setup, with *Do this later*; it stays reachable
// from Overview's needs-you and from Settings until the host is live."
//
// The one read the connect step makes, and the one question the Overview
// item asks. Both want the same two facts — which host, and whether it is
// live yet — and neither may spend a vendor call to decide what to draw, so
// this reads the row and nothing else (`hostedHostFor`).
//
// Setup finishes without it, and this step stands after setup for the founder who wants to do it
// now.
//
// `null` in every arm a screen cannot honestly draw: no session, no site,
// no hosted destination, a host the record would not name exactly, or a
// host that is already live — the last because a step that says "connect
// your blog" over a blog that is already connected is a screen about
// nothing.
import { cache } from "react";
import { env } from "@/lib/config/env";
import type { DnsRecord } from "@/lib/publish/setup/cards";
import { addressSecuring, recordAdded } from "@/lib/publish/destinations/view";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import { passFor, publishTimeOf, readFreePage, readSetupSiteId } from "./provider";

export interface ConnectModel {
  /** The host the record points at — the customer's own address. */
  hostname: string;
  /** The record itself, as both other screens state it. */
  record: DnsRecord;
  /** The record is already there (`recordAdded`). */
  added: boolean;
  /** The site's publish time as the shell's clock writes it; `null` where unread. */
  publishTime: string | null;
  /** The running pass's step and start, for the status line. */
  pass: { stage: OnboardingStage | null; startedAt: string | null };
  /** The page the account was bought from, and whether it is settled that it goes live first; `null` for none. */
  freePage: { title: string; first: boolean } | null;
}

export const readConnect = cache(async function readConnect(): Promise<ConnectModel | null> {
  const siteId = await readSetupSiteId();
  if (siteId === "") return null;

  const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
  const host = await hostedHostFor(siteId).catch(() => null);
  // A host that is live needs no record from anybody. The step is skipped
  // rather than drawn as already done: `/setup/connect` is a thing to do,
  // and Settings is where a connected blog is read about.
  // While only we are still at it, Overview says so and asks for nothing.
  if (host === null || host.state === "live" || addressSecuring(host.state, host.reason)) return null;

  const { edgeForSite, recordForHost } = await import("@/lib/publish/setup/cards");
  const record = recordForHost({ hostname: host.hostname, siteEdge: edgeForSite({ edge: env.HOSTED_EDGE_CNAME_TARGET, siteId, since: host.since }) });
  if (record === null) return null;
  const [publishTime, pass, freePage] = await Promise.all([publishTimeOf(siteId), passFor(siteId), readFreePage()]);
  return { hostname: host.hostname, record, added: recordAdded(host.state, host.reason), publishTime, pass, freePage };
});
