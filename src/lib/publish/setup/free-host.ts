// SPEC §5 — the hosted address of a website: the first free name, at setup and where a website is corrected before its address was ever live.
import { dbAdmin } from "@/lib/db";
import { checkLabel, DEFAULT_HOSTED_LABEL, HostnameTakenError } from "../destinations/hosted/label";
import { STILL_NOT_LIVE } from "../destinations/store";

/** How many numbered names are tried beside a taken one. */
const NAMES_TRIED = 20;

/** The unique index a second claim on a host violates; Postgres names it in the message. */
export const HOSTNAME_INDEX = "destinations_one_live_hostname";

/** Claims the first free name under the website, so a taken one never stops a founder: the index refuses a name claimed since the check.
 *  `label` is a name still asked for; without one, the name `held` already has under this website stands. */
export async function claimFreeHost(a: {
  domain: string;
  label?: string;
  held: string | null;
  taken(hostname: string): Promise<boolean>;
  claim(hostname: string): Promise<void>;
}): Promise<boolean> {
  const own = a.held?.endsWith(`.${a.domain}`) === true ? a.held.slice(0, -a.domain.length - 1) : DEFAULT_HOSTED_LABEL;
  const asked = checkLabel(a.label ?? own);
  const label = asked.ok ? asked.label : DEFAULT_HOSTED_LABEL;
  for (let n = 1; n <= NAMES_TRIED; n += 1) {
    const hostname = `${n === 1 ? label : `${DEFAULT_HOSTED_LABEL}-${n}`}.${a.domain}`;
    if (await a.taken(hostname)) continue;
    try {
      await a.claim(hostname);
      return true;
    } catch (error) {
      if (!(error instanceof HostnameTakenError)) throw error;
    }
  }
  return false;
}

/** The site's one hosted address as stored. A failed read throws, so it never reads as no address. */
export async function heldHost(siteId: string): Promise<{ id: string; hostname: string | null; live: boolean } | null> {
  const { data, error } = await dbAdmin().from("destinations").select("id, hostname, hostname_state").eq("site_id", siteId).is("deleted_at", null).limit(1);
  if (error !== null) throw new Error(`heldHost: ${error.message}`);
  const row = data[0];
  return row === undefined ? null : { id: row.id, hostname: row.hostname, live: row.hostname_state === "live" };
}

/** Moves an address that was never live to the site's corrected website; one that was live stands, also where it goes live meanwhile. */
export async function moveWaitingHost(a: { siteId: string; domain: string }): Promise<"moved" | "stands" | "none_free"> {
  const held = await heldHost(a.siteId);
  if (held === null || held.hostname === null || held.live) return "stands";
  const { hostnameTaken } = await import("../destinations/hosted/hostname");
  let moved = false;
  const free = await claimFreeHost({
    domain: a.domain,
    held: held.hostname,
    taken: (hostname) => hostnameTaken({ hostname, exceptSiteId: a.siteId }),
    async claim(hostname) {
      const { data, error } = await dbAdmin()
        .from("destinations")
        .update({ hostname, hostname_state: "pending_dns", hostname_checked_at: null, health: "expired" })
        .eq("id", held.id)
        .or(STILL_NOT_LIVE)
        .select("id");
      if (error?.message.includes(HOSTNAME_INDEX)) throw new HostnameTakenError(hostname);
      if (error) throw new Error(`moveWaitingHost: ${error.message}`);
      moved = data.length > 0;
    },
  });
  if (!free) return "none_free";
  if (moved) await attach(held.id);
  return moved ? "moved" : "stands";
}

/** The host's first check, which attaches it. Swallowed: the hourly check attaches it again while it waits. */
export async function attach(destinationId: string): Promise<void> {
  try {
    const { checkHealth } = await import("../destinations/health/check");
    await checkHealth(destinationId);
  } catch {
    // The next health check attaches it.
  }
}
