// The stored half of `homepage.ts`, apart from it so a screen that only asks for a bare name loads no database.
import { dbAdmin } from "@/lib/db";
import { homepageOf, type Homepage } from "./homepage";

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
