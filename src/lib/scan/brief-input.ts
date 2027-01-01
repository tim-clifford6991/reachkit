// src/lib/scan/brief-input.ts — what the brief is told beside the site's pages (SPEC §2): the business's own answers, and the free page it was bought from.
import type { CustomerSaid } from "@/lib/market/infer/brief";
import type { Profile } from "@/lib/market/questions/profile-types";
import { measured, type Measured } from "@/lib/measure/measured";

/** What the business told us itself, off Your Business and setup; `null` where it cannot be read. */
export async function customerSaid(siteId: string, category: string): Promise<CustomerSaid | null> {
  const named = category === "" ? {} : { category };
  try {
    const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
    const { own, job, answers, added, removed } = await readBusinessEdits(siteId);
    const sells = [...new Set([...(added.products ?? []), ...(own.offers ?? []).map((offer) => offer.name)])];
    const never = [...(removed.products ?? []), ...(removed.claims ?? []), ...(removed.audienceTerms ?? [])];
    return {
      ...named,
      ...(own.name === undefined ? {} : { name: own.name }),
      ...(job === null || job.trim() === "" ? {} : { job }),
      ...(answers.buyers === undefined ? {} : { buyers: answers.buyers }),
      ...(answers.edge === undefined ? {} : { edge: answers.edge }),
      ...(sells.length === 0 ? {} : { sells }),
      ...(never.length === 0 ? {} : { never }),
    };
  } catch {
    return null;
  }
}

/** What the site's last stored report read of the business; `null` where there is none. */
export async function reportedProfile(a: { siteId: string; domain: string }): Promise<Measured<Profile> | null> {
  try {
    const { readSiteReport } = await import("./report");
    const market = (await readSiteReport(a))?.market;
    return market === undefined || market.kind === "unmeasured" ? null : measured(market.value.profile, new Date(market.at));
  } catch {
    return null;
  }
}

/** What the free page was written from, the first brief's starting point; `null` where the site was not bought from one. */
export async function freePageRead(siteId: string): Promise<object | null> {
  try {
    const { boughtPage } = await import("@/lib/free-page/live");
    return (await boughtPage(siteId))?.page.business ?? null;
  } catch {
    return null;
  }
}
