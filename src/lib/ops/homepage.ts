// SPEC §5 — our steps for a business with no website: the account is marked once it has paid, its bought name is put on the
// site, and its homepage goes live once a person has read the preview. The job that buys the name takes `name` itself; by hand
// it repairs a name that got stuck, and `another` and `refund` give a customer's answer to one that could not be bought.
import { z } from "zod";
import { accountStore } from "@/lib/account/store";
import { dbAdmin } from "@/lib/db";
import { homepageOf, isBareName } from "@/lib/market/homepage";
import { markHomepage, readHomepage, type HomepageSite } from "@/lib/market/homepage-store";
import { parseStoredMarket, writeSiteMarket } from "@/lib/market/infer/stored";
import { HostnameTakenError, isOwnHost } from "@/lib/publish/destinations/hosted/label";
import { parseDomain } from "@/lib/scan/domain";
import type { Answer } from "./trigger";

export const HomepageBody = z.strictObject({
  kind: z.literal("homepage"),
  email: z.email(),
  step: z.enum(["start", "name", "another", "refund", "live"]),
  /** With `name`: the name as bought, its one colour, and its logo as base64. With `another`: the name to buy instead. */
  domain: z.string().min(1).optional(),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  logo: z.base64().max(700_000).optional(),
});

const refused = (error: string, status = 409): Answer => ({ status, body: { kind: "homepage", error } });
const done = (step: string, body: Record<string, unknown> = {}): Answer => ({ status: 200, body: { kind: "homepage", step, ...body } });

export async function homepageStep(body: z.infer<typeof HomepageBody>): Promise<Answer> {
  const store = accountStore(), found = await store.accountByEmail(body.email);
  if (!found.ok) return refused("unavailable", 503);
  if (found.account === null) return refused("no_account");
  const userId = found.account.id, held = await store.siteForAccount(userId);
  if (!held.ok) return refused("unavailable", 503);
  if (body.step === "start") return start(userId, held);
  if (body.step === "another" || body.step === "refund") return answerFailed(userId, body);

  const siteId = held.siteId, home = siteId === null ? null : await readHomepage(siteId);
  if (siteId === null || home === null) return refused("not_started");
  return body.step === "name" ? name(siteId, userId, home, body) : live(siteId, home.domain);
}

/** What the customer told us to do about a name that could not be bought. The job does it within a quarter of an hour. */
async function answerFailed(userId: string, body: z.infer<typeof HomepageBody>): Promise<Answer> {
  const { anotherName, nameAllBack } = await import("@/lib/account/billing");
  if (body.step === "refund") return (await nameAllBack(userId, new Date())) ? done("refund") : refused("nothing_failed");
  const parsed = parseDomain(body.domain ?? "");
  if (!parsed.ok || !isBareName(parsed.domain)) return refused("bad_domain", 400);
  const asked = await anotherName(userId, parsed.domain, new Date());
  return asked === "asked" ? done("another", { domain: parsed.domain }) : refused(asked);
}

async function marketOf(siteId: string) {
  const { data, error } = await dbAdmin().from("sites").select("market").eq("id", siteId).single();
  if (error !== null) throw new Error(`homepage: could not read the market: ${error.message}`);
  return { stored: parseStoredMarket(data.market), homepage: homepageOf(data.market) ?? {} };
}

/** Pricing sells the plan to a business with no website too, and only this marks that site; the checkout we open marks its own. */
async function start(userId: string, held: { siteId: string | null; domain: string | null }): Promise<Answer> {
  if (held.domain !== null && (held.siteId === null || (await readHomepage(held.siteId)) === null)) return refused("has_website");
  let siteId = held.siteId;
  if (siteId === null) {
    const added = await accountStore().insertSite({ userId, domain: null, provisionedFromScanId: null });
    if (!added.ok) return refused("retry");
    siteId = added.id;
  }
  await markHomepage(siteId);
  return done("start", { siteId });
}

/** Puts the bought name on the site and nothing else: what the business told us came first and stands. */
async function name(siteId: string, userId: string, held: HomepageSite, body: z.infer<typeof HomepageBody>): Promise<Answer> {
  const parsed = parseDomain(body.domain ?? held.domain ?? "");
  // A longer name would read as an article host at the edge.
  if (!parsed.ok || !isBareName(parsed.domain) || isOwnHost(parsed.domain)) return refused("bad_domain", 400);
  const domain = parsed.domain;
  // A mistyped name is put right the same way, until the homepage is approved under it.
  if (held.domain !== null && held.domain !== domain && held.homepage.approved === true) return refused("already_named");
  const logo = body.logo === undefined ? null : Buffer.from(body.logo, "base64"), type = logo === null ? null : (await import("@/lib/site-profile/logo")).sniffLogo(logo);
  if (logo !== null && type === null) return refused("bad_logo", 400);
  const { data, error } = await dbAdmin().from("sites").select("setup_completed_at").eq("id", siteId).single();
  if (error !== null) throw new Error(`homepage: could not read setup: ${error.message}`);
  if (data.setup_completed_at === null) return refused("setup_unfinished");
  if (!(await (await import("@/lib/account/billing")).hasActiveAccess(siteId))) return refused("no_access");
  const holders = await accountStore().domainHeld(domain, userId);
  if (!holders.ok) return refused("unavailable", 503);
  if (holders.by.length > 0) return refused("taken");

  const [{ applySetupChoice }, { attach }] = await Promise.all([import("@/lib/publish/setup/apply"), import("@/lib/publish/setup/free-host")]);
  let destinationId: string;
  try {
    // The host first: where another site holds it nothing is written, so the next name is free to try.
    destinationId = await applySetupChoice({ siteId, hostname: domain });
  } catch (failure) {
    if (failure instanceof HostnameTakenError) return refused("taken");
    throw failure;
  }
  const { stored, homepage } = await marketOf(siteId);
  await writeSiteMarket(siteId, { stored: { ...stored, homepage: { ...homepage, ...(body.colour === undefined ? {} : { colour: body.colour }) } }, domain });
  await (await import("@/lib/account/billing")).nameBoughtByHand(userId, domain);
  // Pages are written and wait for it; it serves nothing until the `live` step.
  await attach(destinationId);
  if (logo !== null && type !== null) {
    const profiles = await import("@/lib/site-profile/store");
    if ((await profiles.readSiteProfile(domain)) === null) await profiles.writeSiteProfile({ domain, siteName: null, inventory: [], pagesRead: 0, refreshedAt: new Date() });
    await profiles.writeSiteLogo(domain, { bytes: logo, type, source: "customer" });
  }
  (await import("@/lib/publish/destinations/hosted/cache")).invalidateHosted({ siteId });
  // Once a name: a corrected one is checked anew, and a check still running for the old one stops itself.
  if ((await (await import("@/lib/scan/deep/remeasure")).latestPass(siteId))?.domain !== domain) await (await import("@/jobs/weekly-refresh")).sendFirstPass({ siteId, domain });
  return done("name", { siteId, domain });
}

/** A person has read the preview: the name is served from here on, at once where its record already points at us, else from the hourly check. */
async function live(siteId: string, domain: string | null): Promise<Answer> {
  const { attach, heldHost } = await import("@/lib/publish/setup/free-host");
  const host = await heldHost(siteId);
  if (domain === null || host === null) return refused("not_named");
  const { stored, homepage } = await marketOf(siteId);
  await writeSiteMarket(siteId, { stored: { ...stored, homepage: { ...homepage, approved: true } } });
  await attach(host.id);
  return done("live", { siteId, domain, live: (await heldHost(siteId))?.live === true });
}
