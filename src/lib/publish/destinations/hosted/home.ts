// SPEC §5 — a business whose homepage we keep, as its homepage and its articles draw it: what it saved on Your Business and
// nothing read or concluded of it. Every read throws, so a page is never drawn from half a record.
import { dbAdmin } from "@/lib/db";
import { homepageOf, type Homepage } from "@/lib/market/homepage";
import { phoneOf } from "@/lib/site-profile/main-site-row";
import { readBusinessEdits } from "@/lib/site-profile/business/edits";
import type { BusinessEdits } from "@/lib/site-profile/business/types";
import { askLines, offerLines, savedRecord } from "@/lib/site-profile/knowledge/lines";
import type { HostedIdentity } from "./store";

/** What the business saved, each part absent or empty where it gave none. */
export interface OwnPage extends Homepage {
  readonly place: string | null;
  readonly phone: string | null;
  /** Whether `phone` is a number a visitor can press. */
  readonly callable: boolean;
  readonly address: string | null;
  readonly area: string | null;
  /** One line per day or span, as typed. */
  readonly hours: readonly string[];
  readonly offers: readonly { name: string; price: string }[];
  /** Buyers' questions with an answer. */
  readonly asks: readonly { question: string; answer: string }[];
}

export function ownPageOf(edits: BusinessEdits, homepage: Homepage): OwnPage {
  const record = savedRecord(edits), { own } = record;
  return {
    ...homepage,
    place: own.place ?? null,
    phone: own.phone ?? null,
    callable: phoneOf(own.phone) !== null,
    address: own.address ?? null,
    area: own.area ?? null,
    hours: own.hours?.split("\n") ?? [],
    offers: offerLines(record).map(({ name, price }) => ({ name, price })),
    asks: askLines(record).filter((ask) => ask.answer !== "").map(({ question, answer }) => ({ question, answer })),
  };
}

/** Whether "How to reach us" has anything to show. */
export const reachable = (own: OwnPage): boolean => own.phone !== null || own.address !== null || own.area !== null || own.hours.length > 0;

/** The identity of a business whose homepage we keep. `domain` is empty until its name is bought. */
export async function homeIdentity(a: { siteId: string; domain: string }): Promise<HostedIdentity & { own: OwnPage }> {
  const [edits, site, logo] = await Promise.all([
    readBusinessEdits(a.siteId),
    dbAdmin().from("sites").select("market").eq("id", a.siteId).limit(1),
    dbAdmin().from("site_profiles").select("logo_type").eq("domain", a.domain).limit(1),
  ]);
  const error = site.error ?? logo.error;
  if (error !== null) throw new Error(`homepage of ${a.siteId}: ${error.message}`);
  return {
    name: edits.own.name ?? a.domain,
    logoType: logo.data?.[0]?.logo_type ?? null,
    line: edits.job?.trim() || null,
    own: ownPageOf(edits, homepageOf(site.data?.[0]?.market) ?? {}),
  };
}
