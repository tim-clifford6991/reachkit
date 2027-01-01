// SPEC.md §2 ("what is stored") · §5 Rules ("The site profile is confirmed here") · §12.
//
// The profile's reads and writes, and the one rule that keeps a customer's
// own words safe from a refresh.
//
// **Two rows, two owners.** `site_profiles` is derived and domain-keyed:
// every field is what a crawl and one model call read, and the weekly pass
// overwrites all of it. `sites.voice_text` is the customer's — what they
// confirmed or edited at setup and in settings — and `sites.voice_edited_at`
// is the stamp that says so. `adoptVoiceText` seeds the customer's field
// from the derived one **only while that stamp is null**, which is how §5's
// "a customer edit to the voice is not overwritten by a refresh" is kept:
// after the first edit the two are separate facts and the customer's wins,
// for ever, with no second door.
//
// **Why drafting is not changed by any of this.** Generation reads
// `sites.voice_text` and nothing else (`src/lib/generate/voice/inputs.ts`,
// whose closed struct has no member a derived artifact could arrive
// through). Seeding that one field is therefore the whole of what "the
// stored text is what drafting reads" requires — no new path into a
// prompt, and the promise stays checkable by reading that type.
import { dbAdmin, type Json, type TablesInsert, type TablesUpdate } from "@/lib/db";
import type { InventoryRow, SiteProfile, VoiceSummary } from "./types";
import { LOGO_TYPES, type LogoType, type SiteLogo } from "./logo";
import type { FullLogo } from "./full-logo";
import { storedSiteName } from "./site-name";
import { mainSiteOf, type MainSite } from "./main-site-row";
import { invalidateReport } from "@/lib/scan/report-cache";

// `logo_type` stands for the kept logo: the table holds it null exactly when `logo_image` is null.
const COLUMNS = "domain, site_name, products, claims, voice, inventory, pages_read, refreshed_at, logo_type";

/** A jsonb column read back as `unknown`, narrowed to a list of strings.
 *  Structural, never thrown on: a row written by an older shape is read as
 *  what of it still parses rather than taking a screen down. */
function stringList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function inventoryOf(value: unknown): readonly InventoryRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is InventoryRow => {
    if (entry === null || typeof entry !== "object") return false;
    const row = entry as Record<string, unknown>;
    return (
      typeof row.url === "string" &&
      typeof row.title === "string" &&
      typeof row.h1 === "string" &&
      typeof row.purpose === "string"
    );
  });
}

function voiceOf(value: unknown): VoiceSummary | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.text !== "string" || typeof v.tone !== "string" || typeof v.person !== "string") return null;
  return {
    text: v.text,
    tone: v.tone,
    person: v.person,
    vocabulary: stringList(v.vocabulary),
    claimsToKeep: stringList(v.claimsToKeep),
    claimsToAvoid: stringList(v.claimsToAvoid),
  };
}

/** The profile for one domain, or `null` where no pass has built one. */
export async function readSiteProfile(domain: string): Promise<SiteProfile | null> {
  const { data, error } = await dbAdmin()
    .from("site_profiles")
    .select(COLUMNS)
    .eq("domain", domain)
    .limit(1);
  if (error) throw new Error(`site profile: could not read ${domain}: ${error.message}`);
  const row = data?.[0];
  if (row === undefined) return null;
  return {
    domain: row.domain,
    // An older stored name may be a whole page title; it is read as the brand, like a new one, and
    // a call to action, a category, a placeholder or a bot-protection page's name is read as none;
    // the stored home title says how the site cases its name.
    siteName: storedSiteName(row, inventoryOf(row.inventory)[0]?.title),
    products: stringList(row.products),
    claims: stringList(row.claims),
    voice: voiceOf(row.voice),
    inventory: inventoryOf(row.inventory),
    pagesRead: row.pages_read,
    refreshedAt: new Date(row.refreshed_at),
    hasLogo: row.logo_type != null,
  };
}

/**
 * One pass's reading of a site, written whole. An upsert on the domain because a refresh replaces
 * the derived facts rather than accumulating them: §12's profile is what the site says *now*, and a
 * merge would leave a page that has since been deleted in the inventory drafting links from.
 *
 * **What a pass did not read, it does not erase.** The crawl reads the
 * pages, and the brief reads the business off them (`writeSiteReading`), so
 * the products, the claims and the voice are not among the columns named
 * here: the upsert leaves them as they are stored.
 *
 * The inventory, the count, the name and the timestamp are always
 * written: every pass reads them, so every pass has the newest truth
 * about them.
 */
export async function writeSiteProfile(p: SiteProfile): Promise<void> {
  const values: TablesInsert<"site_profiles"> = {
    domain: p.domain,
    site_name: p.siteName,
    inventory: p.inventory.map((row) => ({ ...row })),
    pages_read: p.pagesRead,
    refreshed_at: p.refreshedAt.toISOString(),
  };
  const { error } = await dbAdmin()
    .from("site_profiles")
    .upsert(values, { onConflict: "domain" });
  if (error) throw new Error(`site profile: could not write ${p.domain}: ${error.message}`);
  invalidateReport(p.domain);
}

/** What was read of the business itself: a part not handed over stays as it is stored. */
export async function writeSiteReading(domain: string, read: { siteName?: string | null; products?: readonly string[]; claims?: readonly string[]; voice?: VoiceSummary }): Promise<void> {
  const { siteName, products, claims, voice } = read;
  const values: TablesUpdate<"site_profiles"> = {
    ...(siteName === undefined ? {} : { site_name: siteName }),
    ...(products === undefined ? {} : { products: [...products] }),
    ...(claims === undefined ? {} : { claims: [...claims] }),
    ...(voice === undefined ? {} : { voice: { ...voice, vocabulary: [...voice.vocabulary], claimsToKeep: [...voice.claimsToKeep], claimsToAvoid: [...voice.claimsToAvoid] } }),
  };
  const { error } = await dbAdmin().from("site_profiles").update(values).eq("domain", domain);
  if (error) throw new Error(`site profile: could not write the reading of ${domain}: ${error.message}`);
  invalidateReport(domain);
}

/** The site's pages were read again just now, whether or not any had changed. */
export async function markSiteRead(domain: string): Promise<void> {
  const { error } = await dbAdmin().from("site_profiles").update({ refreshed_at: new Date().toISOString() }).eq("domain", domain);
  if (error) throw new Error(`site profile: could not mark ${domain} read: ${error.message}`);
}

/**
 * Seeds `sites.voice_text` from the profile's derived voice, and answers
 * whether it wrote.
 *
 * The `is("voice_edited_at", null)` filter is the whole guard, and it is
 * in the statement rather than in a read-then-write around it on purpose:
 * a customer saving their voice while a weekly pass is mid-flight would
 * win a check-then-write race in exactly the case the rule exists for.
 * Postgres decides it, once.
 */
export async function adoptVoiceText(a: { siteId: string; domain: string }): Promise<boolean> {
  const profile = await readSiteProfile(a.domain);
  const text = profile?.voice?.text;
  if (text === undefined || text === "") return false;

  const { data, error } = await dbAdmin()
    .from("sites")
    .update({ voice_text: text })
    .eq("id", a.siteId)
    .is("voice_edited_at", null)
    .select("id");
  if (error) throw new Error(`site profile: could not seed the voice for ${a.siteId}: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** The customer's own edit — from setup or from settings, the same write.
 *  The stamp is what every later refresh reads, so it is set by the same
 *  statement that stores the text: a text saved without its stamp would be
 *  overwritten by the next Monday's pass. */
export async function saveVoiceText(a: { siteId: string; text: string }): Promise<void> {
  const { error } = await dbAdmin()
    .from("sites")
    .update({ voice_text: a.text, voice_edited_at: new Date().toISOString() })
    .eq("id", a.siteId);
  if (error) throw new Error(`site profile: could not save the voice for ${a.siteId}: ${error.message}`);
}

/** The voice the customer fixed for their pages in Settings (SPEC §7): `null` hands the choice back
 * to ReachKit. */
export async function saveWritingVoice(a: { siteId: string; voice: "ours" | "guide" | "short" | null }): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ writing_voice: a.voice }).eq("id", a.siteId);
  if (error) throw new Error(`site profile: could not save the writing voice for ${a.siteId}: ${error.message}`);
}

/**
 * The logo a pass read, written beside the profile it belongs to. Only a pass that found one
 * writes: a read that timed out says nothing about the site, and must not take away the mark an
 * earlier pass kept. The row exists — `writeSiteProfile` has just upserted it.
 */
export async function writeSiteLogo(domain: string, logo: SiteLogo): Promise<void> {
  const { error } = await dbAdmin()
    .from("site_profiles")
    .update({
      // PostgREST takes a `bytea` as Postgres's own hex spelling.
      logo_image: `\\x${logo.bytes.toString("hex")}`,
      logo_type: logo.type,
    })
    .eq("domain", domain);
  if (error) throw new Error(`site profile: could not write the logo of ${domain}: ${error.message}`);
  invalidateReport(domain);
}

/**
 * The full logo a pass judged, beside the mark and never touching it: kept, or cleared where the pass found
 * definitely none, because a full logo that now reads wrong must not keep showing. A read that timed out never
 * comes here.
 */
export async function writeFullLogo(domain: string, logo: FullLogo | null): Promise<void> {
  const { error } = await dbAdmin()
    .from("site_profiles")
    .update({
      logo_full_image: logo === null ? null : `\\x${logo.bytes.toString("hex")}`,
      logo_full_type: logo?.type ?? null,
      logo_full_source: logo?.source ?? null,
      logo_full_tone: logo?.tone ?? null,
    })
    .eq("domain", domain);
  if (error) throw new Error(`site profile: could not write the full logo of ${domain}: ${error.message}`);
  invalidateReport(domain);
}

/** The stored logo of one domain, the square mark or with `full` the full logo, or `null` where no pass kept one. */
export async function readSiteLogo(domain: string, full = false): Promise<{ bytes: Buffer; type: LogoType } | null> {
  const { data, error } = await dbAdmin()
    .from("site_profiles")
    .select(full ? "logo_full_image, logo_full_type" : "logo_image, logo_type")
    .eq("domain", domain)
    .limit(1);
  if (error) throw new Error(`site profile: could not read the logo of ${domain}: ${error.message}`);
  const row = data?.[0] as Partial<Record<"logo_image" | "logo_type" | "logo_full_image" | "logo_full_type", string | null>> | undefined;
  if (row === undefined) return null;
  const [bytes, kind] = "logo_full_image" in row ? [row.logo_full_image, row.logo_full_type] : [row.logo_image, row.logo_type];
  const type = LOGO_TYPES.find((t) => t === kind);
  if (bytes == null || type === undefined || !bytes.startsWith("\\x")) return null;
  return { bytes: Buffer.from(bytes.slice(2), "hex"), type };
}

/** Whether a logo is stored for the domain, read without its bytes. */
export async function hasSiteLogo(domain: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from("site_profiles")
    .select("domain")
    .eq("domain", domain)
    .not("logo_image", "is", null)
    .limit(1);
  if (error) throw new Error(`site profile: could not read whether ${domain} has a logo: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** What the scan read of the main site, written beside the profile it was read with. Its own
 * statement, as the logo is: a pass whose write of it fails still keeps the profile. */
export async function writeMainSite(domain: string, mainSite: MainSite): Promise<void> {
  const { error } = await dbAdmin()
    .from("site_profiles")
    .update({ main_site: mainSite as unknown as Json })
    .eq("domain", domain);
  if (error) throw new Error(`site profile: could not write the main site of ${domain}: ${error.message}`);
}

/** The stored reading of one domain's main site, or `null` where no pass
 *  kept one or it cannot be read. Never throws: every reader has a way to
 *  draw without it. */
export async function readMainSite(domain: string): Promise<MainSite | null> {
  try {
    const { data, error } = await dbAdmin()
      .from("site_profiles")
      .select("main_site")
      .eq("domain", domain)
      .limit(1);
    if (error) return null;
    return mainSiteOf(data?.[0]?.main_site ?? null);
  } catch {
    return null;
  }
}
