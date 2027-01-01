// src/lib/market/rivals/reach.ts
//
// Whether a pass's market is a local one: the businesses of one town, where the map leads and a
// rival is found on two searches, or a national one, where one search finds a rival. Read from what
// the site says of itself, never from the map alone: a national bookkeeping or forms company is
// shown a map on some of its searches too.
//
// Pure: no I/O, no clock. It reads what a pass, or a stored report, holds.
import { BUSINESS_KINDS, isBusinessKind } from "../kinds";
import { IN_PERSON_TYPES } from "@/lib/business/identity";
import type { MarketSerp } from "../views";

/** What the profile says of the business, as far as reach goes. `town` is `""`
 * where the pages name none, and absent on a profile read before it was asked. */
export interface ReachProfile {
  town?: string;
  offeringType?: string;
  category?: string;
  /** How far it sells and what kind of business it is, where the profile read them. */
  reach?: unknown;
  kind?: unknown;
}

/** A business the profile reads as selling beyond one town, or as a kind bought from anywhere. */
function sellsBeyondTown({ reach, kind }: ReachProfile): boolean {
  return (reach !== undefined && reach !== "local") || (isBusinessKind(kind) && !BUSINESS_KINDS[kind].placed);
}

/**
 * The town a profile read, where it is the business's market: none for a business the profile reads
 * as selling across a country or beyond, or as software or teaching, which are bought from
 * anywhere. close.com, a CRM, read "Austin, Texas" off its footer and was stored as local to
 * Austin. `undefined` on a profile read before the town was asked.
 */
export function profileTown(profile: ReachProfile): string | undefined {
  if (profile.town === undefined) return undefined;
  return sellsBeyondTown(profile) ? "" : profile.town.trim();
}

function inPersonType(type: string | undefined): boolean {
  return type !== undefined && IN_PERSON_TYPE.has(type.toLowerCase());
}

/** schema.org's in-person types, as `parse.ts` keeps them (lower case). */
const IN_PERSON_TYPE: ReadonlySet<string> = new Set(IN_PERSON_TYPES.map((type) => type.toLowerCase()));

/** An offering that is bought from anywhere: software, an app, a platform,
 *  anything sold online. */
const ONLINE_OFFERING = /\b(software|saas|apps?|platforms?|cloud|api|plugins?|online|digital)\b/i;

/** An offering carried out or sold where the business is: a restaurant, a
 *  café, a trade, a clinic, a salon, a shop counter. */
const IN_PERSON_OFFERING = new RegExp(
  "(?<![\\p{L}\\p{N}])(?:" +
    "restaurants?|caf[eé]s?|coffee (?:shop|house|bar)s?|bakery|bakeries|bistro|brasserie|diner|pubs?|wine bar|cocktail bar|pizzeria|takeaway|" +
    "hotels?|guest ?house|salons?|barbers?|spa|clinics?|dental|dentists?|doctors?|physio\\p{L}*|chiropract\\p{L}*|veterinar\\p{L}*|opticians?|pharmacy|" +
    "gyms?|fitness studio|plumb\\p{L}*|electricians?|roof\\p{L}*|hvac|locksmiths?|mechanics?|garage|repair shop|cleaning services?|landscap\\p{L}*|" +
    "gardeners?|removals|movers|decorators?|carpenters?|joinery|handyman|builders?|pest control|florists?|butchers?|retail|local|in-person|walk-in" +
    ")(?![\\p{L}\\p{N}])" +
    // German names a trade inside a compound: "Handwerksbäckerei".
    "|\\p{L}*(?:bäckerei|backwaren|konditorei|metzgerei|friseur|zahnarzt|praxis|klempner|sanitär|elektriker|handwerk)\\p{L}*",
  "iu"
);

/**
 * Whether the market is local. In order:
 *
 * 1. A pass measured in a town, a profile that read a town it sells in
 *    (`profileTown`), or structured data of a business carried out in
 *    person: local.
 * 2. A profile that read no town: national, whatever the map shows.
 * 3. A profile never asked for a town, as the brief's is not: what it reads of the business's reach.
 * 4. A report stored before the profile read either: local only where
 *    the profile reads the business as one carried out or sold in person,
 *    and a map on its searches bears that out. The map is corroboration,
 *    never the reason on its own.
 * 5. No profile at all: national.
 */
export function readsLocal(a: {
  /** The pass measured in a town (`locale.place`). */
  measuredInTown: boolean;
  profile: ReachProfile | null;
  /** The home page's schema.org types, as the on-page read kept them. */
  schemaTypes: readonly string[];
  serps: readonly MarketSerp[];
}): boolean {
  if (a.measuredInTown) return true;
  const town = a.profile === null ? undefined : profileTown(a.profile);
  if (town !== undefined && town !== "") return true;
  if (a.schemaTypes.some((type) => inPersonType(type))) return true;
  if (a.profile === null || town !== undefined) return false;
  if (a.profile.reach !== undefined) return !sellsBeyondTown(a.profile);
  const offering = `${a.profile.offeringType ?? ""} ${a.profile.category ?? ""}`;
  if (ONLINE_OFFERING.test(offering) || !IN_PERSON_OFFERING.test(offering)) return false;
  return a.serps.some((serp) => (serp.localPack?.length ?? 0) > 0);
}
