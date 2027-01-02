// SPEC §7 *Every day has a new page* — what a day's write reads once for the day, before any topic's pack is built.
import { undatedPrice } from "@/lib/fact-changes/match";
import { endingPrices } from "@/lib/fact-changes/store";
import type { Language } from "@/lib/locale/locales";
import { withoutPlace } from "@/lib/locale/place";
import { writingLocale } from "@/lib/locale/site";
import { sitePagesFor, type Opportunity } from "@/lib/opportunities";
import type { StoredReport } from "@/lib/scan/report";
import { newSite } from "./day-refresh";
import { withBefore } from "./fact";
import { clusterLinkTargets, knownLinkTargets as knownContentTargets, siteLinkTargets, urlKey, type LinkTarget } from "./links/select";
import { targetSearches } from "./pipeline";
import { siteRulesOf } from "./pipeline/battery";
import { allowedFacts, readAllFacts, readDemoPhrases } from "./pipeline/grounding";
import { confirmedForWriting, type ConfirmedForWriting } from "./voice/confirmed";
import { siteWritingMarket } from "./voice/market";
import { generateStore, type SiteFacts } from "./store";

/** `value` without each listed text, or item by its text, that `lasts` refuses. */
function lastingOnly<T>(value: T, lasts: (text: string) => boolean): T {
  if (Array.isArray(value)) return value.filter((item) => lasts(typeof item === "string" ? item : String((item as { text?: unknown; name?: unknown } | null)?.text ?? (item as { name?: unknown } | null)?.name ?? ""))).map((item) => lastingOnly(item, lasts)) as T;
  return typeof value === "object" && value !== null ? (Object.fromEntries(Object.entries(value).map(([key, held]) => [key, lastingOnly(held, lasts)])) as T) : value;
}

/** Whether what a text offers still stands. A price that ends this week is given to no page: it would be wrong within days.
 *  Nor is a free offer that may be over. */
export async function lastingOn(siteId: string, said: Pick<ConfirmedForWriting, "lapsed">, language: Language): Promise<(text: string) => boolean> {
  const ending = await endingPrices(siteId, new Date());
  return (text) => !ending.some((change) => undatedPrice(text, change, language)) && !said.lapsed.some((offer) => offer.test(text));
}

export async function dayInputs(a: { siteId: string; site: SiteFacts; report: StoredReport; opportunity: Opportunity; live?: { url: string } | undefined }) {
  const store = generateStore();
  // A page written again neither links itself nor is measured against itself.
  const other = (url: string | null): boolean => a.live === undefined || url === null || urlKey(url) !== urlKey(a.live.url);
  const { site, report, opportunity } = a;

  const ruleInputs = siteRulesOf(site, report, await newSite(a.siteId, new Date()));
  // The confirmed business profile, the customer's corrections over the crawl, as both screens read it, once for the day.
  const said = await confirmedForWriting({ siteId: a.siteId, domain: site.domain });
  // The page is researched and written in the site's own country and language.
  const locale = await writingLocale(a.siteId);
  const lasting = await lastingOn(a.siteId, said, locale.language);
  const confirmed = { ...said, profile: lastingOnly(said.profile, lasting) };
  // The voice the customer fixed in Settings, where they did. A failed read never stops the day's page.
  const writingVoice = await store.writingVoice(a.siteId).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "writing_voice_unread", siteId: a.siteId, error: String(error).slice(0, 200) }));
    return null;
  });

  // SPEC §7: the page is written for the site's market in force (`sites.market`) — the report's
  // category is the one that pass was bought under, and stands in only where no market is stored.
  const writingFor = siteWritingMarket(site, report, confirmed);
  const category = writingFor.category;

  // SPEC §7: the site's own pages from the profile's inventory, the cluster's earlier live pages,
  // and the pages the site already has — what the page links, read once for the day.
  const inventory = await store.siteInventory(site.domain);
  const earlier =
    opportunity.clusterKey === null ? [] : await store.clusterPages(a.siteId, opportunity.clusterKey);
  const known = await store.knownPages(a.siteId, inventory);
  const linksFor = (o: Opportunity): LinkTarget[] => {
    const selfUrl = o.family === "improve" ? o.targetRef : null;
    // The town a local business serves is on most of its pages: sharing it brings no page near the topic.
    const serves = site.market?.current?.serves;
    const query = serves == null ? (o.targetQuery ?? "") : withoutPlace(o.targetQuery ?? "", serves);
    const chosen: LinkTarget[] = [
      ...siteLinkTargets({ domain: site.domain, inventory, query, selfUrl }),
      ...clusterLinkTargets(earlier),
    ];
    return [
      ...chosen,
      ...knownContentTargets(known, { domain: site.domain, query, selfUrl, already: chosen }),
    ].filter((link) => other(link.url));
  };
  // SPEC §7: every page the site has published or planned, each with its address where it
  // is live.
  const sitePages = (await sitePagesFor(a.siteId, { except: opportunity.id })).map((page) => ({
    ...page,
    url: page.title === null ? null : (known.find((held) => held.title === page.title)?.url ?? null),
  })).filter((page) => other(page.url));

  // The customer's own passages, the pages that speak to the target first, minus the ones they
  // switched off.
  const facts = withBefore(allowedFacts(
    await readAllFacts({ siteId: a.siteId, target: targetSearches(opportunity)[0] }),
    confirmed.factsOff
  ).filter((sourced) => lasting(sourced.fact.passage)), lasting);
  // What no page may repeat whole: the site's demo phrases — the ones kept with its knowledge base
  // ride in `neverRepeat`.
  const demoPhrases = [
    ...(await readDemoPhrases({ siteId: a.siteId }).catch(() => [])),
    ...confirmed.neverRepeat,
  ];

  // What the site's live pages already say, so a fact said on two of them is offered last. A read
  // that fails (`null`) offers them as before.
  const livePages = await store.livePages(a.siteId).then((pages) => pages.filter((page) => other(page.url)), () => null);

  return { ruleInputs, confirmed, offered: said.profile, locale, writingVoice, writingFor, category, known, linksFor, sitePages, facts, demoPhrases, livePages, lasting };
}
