// src/lib/market/infer/types.ts — the market and rivals ReachKit concludes for a site, with a
// reason for each (SPEC §0 Market and Rival, §5 and §6).
//
// Plain data only, so the setup screen, Settings, the passes and the
// offline proof can all name these without a runtime edge into the model
// seam.

import type { Place } from "@/lib/locale/locales";
import type { ServingArea, ServingEvidence } from "@/lib/locale/place";
import type { BusinessKind } from "@/lib/market/kinds";
import type { Profile } from "@/lib/market/questions/profile-types";
import type { Homepage } from "../homepage";

/** What a rival was concluded from — the three kinds of evidence, in order. */
export type RivalBasis = "ai_answer" | "ranks" | "same_job";

export interface RivalConclusion {
  /** Registrable domain, lower-cased. */
  domain: string;
  /** The product's own name, as a buyer says it. */
  name: string;
  basis: RivalBasis;
  /** One line: why this is a rival. */
  reason: string;
  /** The keywords a buyer types to find the product, lower-cased: its name, unless most people
   * typing that want something else, and the name as buyers qualify it ("notion calendar"). Empty
   * where nothing a buyer types means this product. Absent on an older rival, which is read under
   * its name. */
  searchNames?: readonly string[];
  /** How closely it does the business's own job (SPEC §6): `partial` where it does part of the job,
   * serves another kind of buyer, or is a free or single-purpose tool this business's buyer would
   * not choose instead. Absent reads as direct. */
  closeness?: "direct" | "partial";
  /** Its brand's searches a month in the market's location, the most under any of `searchNames`
   * (SPEC §6). Absent until a pass has read it. */
  volume?: number;
  /** True where the company trades across the country — a chain, a franchise or a national brand
   * (SPEC §6). For a business that serves one place it is a rival only where that place's own
   * results show it, and its brand is weighed there. */
  national?: true;
}

/** How often the business's and its rival candidates' brands are searched. `brands` is keyed by the
 * keyword read, lower-cased, and holds every candidate a pass read, so the next pass buys only new
 * names. */
export interface BrandDemand {
  /** When the volumes were read, ISO. */
  at: string;
  /** The business's own brand, searches a month. */
  own: number;
  brands: Readonly<Record<string, number>>;
  /** The derived comparison searches ("profound alternatives", "profound vs otterly") and their
   * monthly volume, read in the same call as the brands (SPEC §6). Never a brand: nothing that
   * reads `brands` as the products of a market reads these. */
  searches?: Readonly<Record<string, number>>;
}

/** One search term buyers type for the market, with how often it is searched (SPEC §6). */
export interface MarketTerm {
  /** As a title would write it: "AI SEO", "generative engine optimization". */
  term: string;
  /** Searches a month in the market's location. 0 where the vendor has
   *  none: the term stays internal and is never printed. */
  volume: number;
  /** True where the phrase mostly means something else to the people who
   *  type it ("geo", "aeo"). Never the search term, never printed. */
  polluted?: true;
}

/** The structured market, concluded from evidence. */
export interface MarketConclusion {
  /** Who buys. */
  buyer: string;
  /** The job they hire the product for. */
  job: string;
  /** The category, in the words a buyer would search. */
  category: string;
  /** Two to four other names buyers use for the same category. */
  synonyms: readonly string[];
  differentiators: readonly string[];
  /** Which of the two no passage of the site bears out: they steer the searches and never reach a page. Absent on a market read before its lines were checked. */
  assumed?: readonly ("buyer" | "job")[];
  /** Adjacent markets this site is not in — the head categories a guess
   *  could slide into. */
  notOurMarket: readonly string[];
  /** Up to four named things whose changes alter what the buyer does: the weekly news read searches them. */
  watch?: readonly string[];
  /** One line: why this category. */
  categoryReason: string;
  /** Three to five real competitors, closest first. */
  rivals: readonly RivalConclusion[];
  /** The market's candidate search terms with their measured volume, most searched first. Absent
   * until a pass has read them. */
  terms?: readonly MarketTerm[];
  /** The most-searched term that is on the market and not polluted by another meaning; `null` where
   * none of `terms` is searched. */
  searchTerm?: string | null;
  /** What the buyer has to solve around what the business sells, as they search it, most searched
   * first (SPEC §6). Never a name of the market: only topics start from them. Absent until read. */
  needs?: readonly MarketTerm[];
  /** When `terms` and `needs` were read, ISO. */
  termsAt?: string;
  /** Brand search volume for the business and its rival candidates. Absent until a pass has read
   * it. */
  demand?: BrandDemand;
  /** The searches a pass was about to measure, judged against this market (SPEC §6): `true` where a
   * buyer who types it wants what this business sells, `false` where it mostly means something
   * else, belongs to another market or is a company's name. Keyed by the search, lower-cased. A
   * new market starts empty. */
  judged?: Readonly<Record<string, boolean>>;
  /** The kind of business, from the closed list (SPEC §6). Absent on an older market, which is read
   * as software. */
  kind?: BusinessKind;
  /** The one city or metro the conclusion read the business as serving; `null` where it read a
   * business that sells nationally or online. What a pass measures in is `StoredMarket.area`. */
  serves?: Place | null;
  /** What on the site said it serves that place. A place the market call named with nothing of the
   * site to bear it out is not kept: `serves` is then `null`. */
  servesBecause?: ServingEvidence;
}

/** One line of the brief: the passage that says it and the page it is on, or `assumed`, which never reaches a page. `at` is the
 * day it was first read, so the lines of the newest read are what changed. */
export interface BriefLine {
  about: "buyer" | "job" | "product" | "claim" | "difference";
  text: string;
  at: string;
  quote?: string;
  source?: string;
  assumed?: true;
}

/** What a paying business is, read once and kept (SPEC §2). It outlives its market: a changed market keeps it, a changed website does not. */
export interface Brief {
  /** What the business calls itself; `null` where its pages never say. */
  name: string | null;
  /** What its searches are chosen by. */
  profile: Profile;
  lines: readonly BriefLine[];
  /** Who sets the industry's facts. Names to ask, never a fact. */
  industry: readonly { name: string; domain: string; sets: string }[];
  readAt: string;
  /** Of the words it was read from: the same words are not read twice. */
  hash: string;
  /** How many pages it was read from. */
  pages: number;
}

/**
 * What `sites.market` holds: the market in force, the one a pass inferred that differs from it and
 * waits for a second pass, and the founder's overrides. `current` is what the passes measure; a
 * field the founder overrode is never replaced by a conclusion.
 */
export interface StoredMarket {
  current: MarketConclusion | null;
  /** When `current` was adopted, ISO. */
  adoptedAt: string | null;
  /** A differing conclusion seen once, waiting to be seen again. */
  pending: MarketConclusion | null;
  /** True where the founder set the category themselves. */
  categoryOverridden: boolean;
  /** True where the founder set the rivals themselves. */
  rivalsOverridden: boolean;
  /** Absent until a paid pass has read the business. */
  brief?: Brief;
  /** Rivals in force that the last pass left out (SPEC §6): one is dropped only when the next pass
   * leaves it out as well. Domains. */
  rivalsLeftOut?: readonly string[];
  /** Rivals the last pass wanted and held back one pass. Domains. */
  rivalsWaiting?: readonly string[];
  /** The category the rivals in force were found for, while some the last pass left out are of another market than `current`. */
  rivalsMarket?: string;
  /** Where the business serves: the founder's answer at setup, else what the first pass that read
   * it concluded. Absent until one of them has said. It does not move with the market. */
  area?: ServingArea;
  /** When a pass last reached a conclusion on the rivals, ISO: a re-check the cap refused or that
   * failed leaves it as it was. */
  rivalsCheckedAt?: string;
  /** When the customer said the market adopted at `adoptedAt` is right, or corrected what stands beside it, ISO.
   * A mark, never an override: every check goes on, and a newly adopted market has none. */
  confirmedAt?: string;
  /** Present where the business has no website and we keep its homepage. */
  homepage?: Homepage;
}

export const EMPTY_STORED_MARKET: StoredMarket = Object.freeze({
  current: null,
  adoptedAt: null,
  pending: null,
  categoryOverridden: false,
  rivalsOverridden: false,
});
