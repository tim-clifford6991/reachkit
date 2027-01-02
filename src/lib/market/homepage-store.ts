// The stored half of `homepage.ts`, apart from it so a screen that only asks for a bare name loads no database.
import { dbAdmin } from "@/lib/db";
import { homepageOf, type Homepage } from "./homepage";
import { parseStoredMarket, writeSiteMarket } from "./infer/stored";

export interface HomepageSite {
  readonly domain: string | null;
  readonly homepage: Homepage;
}

/** The site's homepage and the name it has, or `null` for a business with a website. A failed read throws. */
export async function readHomepage(siteId: string): Promise<HomepageSite | null> {
  const { data, error } = await dbAdmin().from("sites").select("domain, market").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`readHomepage: ${error.message}`);
  const row = data[0], homepage = homepageOf(row?.market);
  return row === undefined || homepage === null ? null : { domain: row.domain, homepage };
}

/** Marks a site as a business with no website, so setup asks about the business and never for an address. One already marked is left as it is. */
export async function markHomepage(siteId: string): Promise<void> {
  const { data, error } = await dbAdmin().from("sites").select("market").eq("id", siteId).single();
  if (error !== null) throw new Error(`markHomepage: ${error.message}`);
  if (homepageOf(data.market) === null) await writeSiteMarket(siteId, { stored: { ...parseStoredMarket(data.market), homepage: {} } });
}

/** Its customer, or we on their word, put it live: from here on its name may be served. */
export async function approveHomepage(siteId: string): Promise<void> {
  const { data, error } = await dbAdmin().from("sites").select("market").eq("id", siteId).single();
  if (error !== null) throw new Error(`approveHomepage: ${error.message}`);
  await writeSiteMarket(siteId, { stored: { ...parseStoredMarket(data.market), homepage: { ...homepageOf(data.market), approved: true } } });
}
