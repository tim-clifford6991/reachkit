// SPEC §5 — the founder's own "check connection" press, from `/setup` and from Settings.
//
// One Server Function for both screens, so the two cannot come to ask about different hosts or read
// one answer two ways. It names the account, derives the host, and hands back what
// `checkHostnameNow` learned.
//
// **The host is never the browser's.** A signed-in account must not be able
// to attach an arbitrary host to our project, so the host is the one the
// site's own live hosted destination stores.
//
// **Public DNS first**. Before the vendor is asked, the press asks public DNS whether `<host>`
// points at the edge: no credential, so it answers on a deployment with no verification bound too,
// and the founder learns whether they added the record right. The domain list — the certificate —
// stays the second step, where it is bound. A press inside the floor still asks public DNS, which
// is free; only the vendor waits. A refused press carries no DNS answer.
//
// **The engine is imported at the call, not at the top**, since this module is imported statically by client
// components, and the publishing seam reaches `@/lib/db`.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import type { HostnameCheck } from "@/lib/publish/destinations/hosted/hostname";
import type { PublicDns } from "@/lib/publish/destinations/hosted/dns-check";

/** The app's root, redrawn when a press has written a destination's
 *  state. An internal route name, not a customer-visible string. */
const APP_PATH = "/app";

/** The waiting first page once the address is connected, with the moment it goes live written in the site's zone. */
export type FirstPageSaid = { title: string; at: string };

/**
 * What a press answers. `HostnameCheck`'s three outcomes, plus the refusal
 * that stops a press before the vendor is asked.
 *
 * `could_not_ask` says why nothing was asked: `not_configured` is a deployment with no verification
 * bound — pressing again changes nothing, and the founder must not be told to — and `no_answer` is
 * a vendor or read that did not answer this time.
 *
 * `no_host` is an account with no hosted destination to check.
 *
 * `asked`, `too_soon` and `could_not_ask` carry `dns`, what public DNS
 * answered for the host first — `null` where the press never reached it.
 *
 * No member can hold a sentence; the screen chooses the line.
 */
export type ConnectionCheck =
  | (Extract<HostnameCheck, { outcome: "asked" }> & { dns: PublicDns | null; first?: FirstPageSaid })
  | (Extract<HostnameCheck, { outcome: "too_soon" }> & { dns: PublicDns })
  | { outcome: "could_not_ask"; because: "not_configured" | "no_answer"; dns: PublicDns | null }
  | { outcome: "refused"; because: "no_host" };

/** `checkHostnameNow`'s answer, with its "nothing was asked" named and the
 *  DNS answer beside it. The bindings were read before it ran, so here
 *  "nothing was asked" is a vendor that did not answer. An unasked press on a host last found broken recalls no
 *  "live": the row keeps that word while its pages do not open. */
function named(checked: HostnameCheck, dns: PublicDns, ok: boolean): ConnectionCheck {
  switch (checked.outcome) {
    case "could_not_ask":
      return { outcome: "could_not_ask", because: "no_answer", dns };
    case "asked":
      return { ...checked, dns };
    case "too_soon":
      return { ...checked, state: checked.state === "live" && !ok ? null : checked.state, dns };
  }
}

/** Public DNS about `hostname`, against the value this site is shown. */
async function publicDnsOf(hostname: string, siteId: string): Promise<PublicDns> {
  const { checkPublicDns } = await import("@/lib/publish/destinations/hosted/dns-check");
  const { siteEdgeOf } = await import("@/lib/publish/destinations/hosted/hostname");
  return checkPublicDns({ hostname, edge: await siteEdgeOf(siteId) });
}

export async function checkConnection(a: {
  /** Settings and Overview: a setup screen redrawn mid-action is redirected away under its press. */
  redraw?: boolean;
}): Promise<ConnectionCheck> {
  const { currentSession } = await import("@/lib/account/identity");
  const session = await currentSession();
  if (session === null) redirect(SIGNIN_PATH);

  const { siteAddressFor } = await import("../setup/_setup/store");
  const { checkHostnameNow, hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
  const { domainsConfigured } = await import("@/lib/vendors/vercel/domains");
  const site = await siteAddressFor(session.userId);
  if (site === null) return { outcome: "refused", because: "no_host" };
  const destination = await hostedHostFor(site.siteId);

  if (destination === null) return { outcome: "refused", because: "no_host" };
  const dns = await publicDnsOf(destination.hostname, site.siteId);
  const { storePress } = await import("@/lib/publish/destinations/health");
  const redraw = (): void => {
    if (a.redraw === true) revalidatePath(APP_PATH, "layout");
  };
  // A deployment that cannot verify any host asks the vendor nothing and spends no floor: the
  // founder is told what DNS confirmed, and that the second step is not set up.
  if (!domainsConfigured()) {
    await storePress(destination.id, { asked: false, dns });
    redraw();
    return { outcome: "could_not_ask", because: "not_configured", dns };
  }
  const checked = await checkHostnameNow({
    siteId: site.siteId,
    hostname: destination.hostname,
    destinationId: destination.id,
  });
  const answer = named(checked, dns, destination.ok);
  const live = "state" in answer && answer.state === "live";
  // Inside the floor the last answer, stored under half a minute ago, stands.
  if (checked.outcome !== "too_soon" && !live) await storePress(destination.id, { ...checked, asked: checked.outcome === "asked", dns });
  // The card is redrawn from the row, so it says what the answer says.
  if (checked.outcome !== "too_soon" || live) redraw();
  if (answer.outcome !== "asked" || answer.state !== "live") return answer;
  const first = await firstPageOf(site.siteId);
  return first === null ? answer : { ...answer, first };
}

/** What the press says of the waiting first page; unread, the press still says connected. */
async function firstPageOf(siteId: string): Promise<FirstPageSaid | null> {
  try {
    const [{ firstWaiting }, { readPublishingSettings }, { formatMoment }, { siteZone }] = await Promise.all([
      import("@/lib/publish/publishable/first"),
      import("@/lib/publish/settings"),
      import("../app/settings/next-page"),
      import("@/lib/scan/weekly/week"),
    ]);
    const first = await firstWaiting(siteId, new Date());
    if (first === null) return null;
    return { title: first.title, at: formatMoment(first.at, siteZone((await readPublishingSettings(siteId)).timezone)) };
  } catch {
    return null;
  }
}
