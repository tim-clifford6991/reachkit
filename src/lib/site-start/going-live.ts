// SPEC §5 — a homepage from its name on the site to the day it is live: what it still needs, the one step that puts it live,
// and who is told while it waits. The customer's button and our trigger both go through `putLive`.
import { HOME_WAITS } from "@/lib/config/constants";
import { mailOnce } from "@/lib/account/billing";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { EVER, reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { customerAddress } from "@/lib/mail/recipient";
import { buildHomepageWaits } from "@/lib/mail/templates/account";
import { mailWaits } from "@/lib/mail/unsent";
import { approveHomepage, readHomepage } from "@/lib/market/homepage-store";
import { ownPageOf } from "@/lib/publish/destinations/hosted/home";
import { attach, heldHost } from "@/lib/publish/setup/free-host";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { readBusinessEdits } from "@/lib/site-profile/business/edits";

/** What a homepage is not offered without: one thing the business offers, and a phone number or an address. */
export type HomeNeed = "offers" | "reach";

/** `going`: put live, and its address does not answer yet. */
export type HomeStand =
  | { readonly at: "unnamed" }
  | { readonly at: "needs"; readonly name: string; readonly needs: readonly HomeNeed[] }
  | { readonly at: "ready" | "going" | "live"; readonly name: string };

/** `null` for a business with a website. */
export async function homeStands(siteId: string): Promise<HomeStand | null> {
  const [home, host] = await Promise.all([readHomepage(siteId), heldHost(siteId)]);
  if (home === null) return null;
  const name = home.domain;
  if (name === null || host === null) return { at: "unnamed" };
  if (host.live) return { at: "live", name };
  if (home.homepage.approved === true) return { at: "going", name };
  const own = ownPageOf(await readBusinessEdits(siteId), home.homepage);
  const needs: HomeNeed[] = [...(own.offers.length === 0 ? ["offers" as const] : []), ...(own.phone === null && own.address === null ? ["reach" as const] : [])];
  return needs.length > 0 ? { at: "needs", name, needs } : { at: "ready", name };
}

/** Puts a ready homepage live, at once where its name already answers, else from the hourly check. Pressed twice, it is one step;
 *  one that is not ready is left as it is, and the answer says why. */
export async function putLive(siteId: string): Promise<HomeStand | null> {
  const stand = await homeStands(siteId);
  if (stand?.at !== "ready" && stand?.at !== "going") return stand;
  if (stand.at === "ready") await approveHomepage(siteId);
  const host = await heldHost(siteId);
  // Its first check puts the name on the domain list, which nothing does before the approval.
  if (host !== null) await attach(host.id);
  return homeStands(siteId);
}

const TOLD = ["ready", "needs", "waits", "call"] as const;
/** When each was told of this homepage, in ms; absent where it was not. */
type Told = Partial<Record<(typeof TOLD)[number], number>>;

/** Their once-only claims say when, so nothing else is stored. */
async function toldOf(siteId?: string): Promise<ReadonlyMap<string, Told>> {
  const { data, error } = await everyRow(() => dbAdmin().from("job_error_mails").select("error_name, mailed_at").eq("day", EVER).like("error_name", `home-%/${siteId ?? "%"}`).order("error_name"));
  if (error !== null) throw new Error(`homepage told: ${error.message}`);
  const told = new Map<string, Told>();
  for (const { error_name, mailed_at } of data) {
    const [what, id] = error_name.split("/"), kind = TOLD.find((each) => `home-${each}` === what);
    if (kind !== undefined && id !== undefined) told.set(id, { ...told.get(id), [kind]: Date.parse(mailed_at) });
  }
  return told;
}

interface Owed {
  readonly to: string;
  readonly name: string;
  readonly mail: "ready" | "needs" | "waits" | null;
  readonly needs: readonly HomeNeed[];
  /** A person should call. */
  readonly call: boolean;
}

/** What is owed now on a homepage that waits for its customer. Nothing once it was put live, by them or by us. */
async function owedOn(site: { id: string; user_id: string }, told: Told, now: Date): Promise<Owed | null> {
  const past = (at: number | undefined, days: number): boolean => at !== undefined && now.getTime() - at >= days * DAY_MS;
  const remind = told.waits === undefined && past(told.ready, HOME_WAITS.mailDays);
  const call = told.call === undefined && (past(told.ready, HOME_WAITS.callDays) || past(told.needs, HOME_WAITS.callDays));
  if (told.ready !== undefined && !remind && !call) return null;
  const [stand, to] = await Promise.all([homeStands(site.id), customerAddress(site.user_id, now)]);
  if (to === null || (stand?.at !== "ready" && stand?.at !== "needs")) return null;
  const due = stand.at === "needs" ? (told.ready === undefined && told.needs === undefined ? "needs" : null) : told.ready === undefined ? "ready" : remind ? "waits" : null;
  const mail = due === null || (await mailWaits(`home-${due}/${site.id}`)) !== null ? null : due;
  return mail === null && !call ? null : { to, name: stand.name, mail, needs: stand.at === "needs" ? stand.needs : [], call };
}

/** The homepages somebody is owed word of now. */
export async function homesWaiting(now: Date): Promise<readonly string[]> {
  const { data, error } = await everyRow(() => dbAdmin().from("sites").select("id, user_id").not("domain", "is", null).not("market->homepage", "is", null).is("market->homepage->approved", null).order("id"));
  if (error !== null) throw new Error(`homesWaiting: ${error.message}`);
  if (data.length === 0) return [];
  const told = await toldOf(), due: string[] = [];
  for (const site of data) if ((await owedOn(site, told.get(site.id) ?? {}, now)) !== null) due.push(site.id);
  return due;
}

/** Tells the customer their homepage is ready, or what it needs, reminds them once, and tells us once where a person should call. */
export async function tellOfHomepage(siteId: string, now: Date): Promise<{ readonly done: true } | { readonly degraded: string }> {
  const { data, error } = await dbAdmin().from("sites").select("id, user_id").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`tellOfHomepage: ${error.message}`);
  const site = data[0], owed = site === undefined ? null : await owedOn(site, (await toldOf(siteId)).get(siteId) ?? {}, now);
  if (owed === null) return { done: true };
  const { name, mail, needs } = owed;
  if (owed.call) await tellOnce("name-order", `home-call/${siteId}`, (event) => reportIncident({ occasion: "name-order", name, because: "homepage" }, undefined, event), EVER);
  return mail === null ? { done: true } : mailOnce(`home-${mail}/${siteId}`, owed.to, buildHomepageWaits({ mail, name, needs }));
}
