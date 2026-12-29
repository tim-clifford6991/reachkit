// src/lib/locale/place.ts — the one place a local business serves, and how a search says it (SPEC
// §6).
//
// A plumber in Austin was measured on "emergency plumber" (74,000 searches
// a month across the United States) against Roto-Rooter. A business that
// serves one area is measured where it serves: its searches are the service
// plus the place, and its rivals are the ones found there.
//
// Pure: it reads the text it is handed. No fetch, no model call, no clock.
import { parseMarkup } from "@/lib/markup";
import { escapeRegExp } from "@/lib/regexp";
import { COUNTRIES, type Place } from "./locales";

/** What on a site said it serves a place, strongest first (read by `servingEvidence` in
 * `./serving`). */
export const SERVING_EVIDENCE = ["area_served", "service_page", "service_wording", "local_pack", "in_person"] as const;

export type ServingEvidence = (typeof SERVING_EVIDENCE)[number];

function isServingEvidence(value: unknown): value is ServingEvidence {
  return typeof value === "string" && (SERVING_EVIDENCE as readonly string[]).includes(value);
}

/** What is stored of where a site serves (`sites.market.area`). `place` is
 *  `null` for a business that sells nationally or online. */
export interface ServingArea {
  place: Place | null;
  /** Whose answer it is: the founder's at setup, which stands, or what a
   *  pass read of the site. */
  by: "founder" | "read";
  /** True once the search vendor's list was read for `place`, whether or
   *  not it held it: a place the vendor does not list is not asked again. */
  located?: true;
  /** What on the site said it serves the place a pass read. A place read before that issue carries
   * none, and the next pass that reads the site decides it again. */
  because?: ServingEvidence;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

const EDGE_BEFORE = "(?<![\\p{L}\\p{N}])";
const EDGE_AFTER = "(?![\\p{L}\\p{N}])";

/** A postcode as the supported countries write one: "78701", "D-10115", "SW1A 1AA", "K1A 0B6", "D02 AF30", or its first half alone, "LS1".
 *  A number of up to three digits belongs to the name: "100 Mile House", "Dublin 2". */
const POSTCODE = new RegExp(
  `${EDGE_BEFORE}(?:${[
    "(?:[A-Z]{1,2}-)?\\d{4,5}(?:-\\d{4})?",
    "[A-Z]{1,2}\\d[A-Z\\d]?\\s?\\d[A-Z]{2}",
    "[A-Z]\\d[A-Z]\\s?\\d[A-Z]\\d",
    "[A-Z]\\d[\\dW]\\s?(?=[A-Z]*\\d)[A-Z\\d]{4}",
    "[A-Z]{1,2}\\d{1,2}[A-Z]?",
  ].join("|")})${EDGE_AFTER}`,
  "giu"
);

function withoutPostcode(value: string): string {
  return value.replace(POSTCODE, " ").replace(/\s+/g, " ").replace(/^[\s-]+|[\s-]+$/g, "");
}

/** A place as it is kept: a name of letters without its postcode, at most sixty characters. A
 *  founder's "Austin, TX" is the name "Austin" in the region "TX". */
export function placeOf(name: unknown, region?: unknown): Place | null {
  const [head, ...rest] = text(name, 80).split(/\s*,\s*/);
  const named = withoutPostcode((head ?? "").replace(/[^\p{L}\p{N}\s.'’-]/gu, "")).slice(0, 60);
  if (!/\p{L}{2}/u.test(named)) return null;
  const within = withoutPostcode(text(region, 60) || (rest[0] ?? "").slice(0, 60));
  return { name: named, ...(within === "" ? {} : { region: within }) };
}

/** Whether an answer names no place though something was typed: a postcode, say. Empty is an answer of its own. */
export function namesNoPlace(answer: string): boolean {
  return answer.trim() !== "" && placeOf(answer) === null;
}

/** A place as a founder writes it, "Austin, TX"; empty for none. */
export function placeText(place: Place | null | undefined): string {
  return place == null ? "" : place.region === undefined ? place.name : `${place.name}, ${place.region}`;
}

/** A place as the customer reads it back. Once the search vendor's list holds it, a region that list does not know gives way to the first
 *  listed part that is not the city's own name: "Manchester, Greater Manchester" reads "Manchester, England"; a short code ("TX") stands. */
export function shownPlace(place: Place | null | undefined): string {
  if (place?.location === undefined || place.region === undefined || /^\p{L}{2,3}$/u.test(place.region)) return placeText(place);
  const region = folded(place.region);
  const [listed = "", ...within] = place.location.split(",");
  if (within.some((part) => folded(part) === region)) return placeText(place);
  const own = [listed, place.name].map(folded);
  const other = within.slice(0, -1).find((part) => !own.includes(folded(part)));
  return other === undefined ? place.name : `${place.name}, ${other}`;
}

/** Whether the place was looked up and the search vendor's list could not say which it is, so results are the whole country's. */
export function isUnplaced(area: ServingArea | undefined): boolean {
  return area?.located === true && area.place !== null && area.place.location === undefined;
}

/** Whether two answers are one place, as given or as the field reads them back, so a stored place saved untouched is no change. */
export function samePlace(a: Place | null, b: Place | null): boolean {
  const read = (place: Place | null): string[] => [placeText(place), shownPlace(place)].map((said) => placeText(placeOf(said)).toLowerCase());
  const other = read(b);
  return read(a).some((said) => other.includes(said));
}

/** The stored value, read defensively: anything else is "not read yet". */
export function areaOf(value: unknown): ServingArea | null {
  if (!isRecord(value) || (value.by !== "founder" && value.by !== "read")) return null;
  const located = value.located === true ? { located: true as const } : {};
  const because = isServingEvidence(value.because) ? { because: value.because } : {};
  if (value.place === null) return { place: null, by: value.by, ...located };
  if (!isRecord(value.place)) return null;
  const place = placeOf(value.place.name, value.place.region);
  if (place === null) return null;
  const location = text(value.place.location, 160);
  return { place: { ...place, ...(location === "" ? {} : { location }) }, by: value.by, ...located, ...because };
}

/** Lower case, accents folded, punctuation to spaces: how a place and a
 *  search are compared. "Düsseldorf" and "Dusseldorf" are one place. */
export function folded(value: string): string {
  return value
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** The United States' states and Canada's provinces by their postal code:
 *  a founder writes "Portland, OR" and the list says "Oregon". */
export const REGION_CODES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    (
      "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|" +
      "HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|" +
      "MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|" +
      "NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|" +
      "RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|" +
      "WV West Virginia|WI Wisconsin|WY Wyoming|DC District of Columbia|" +
      "AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|ON Ontario|" +
      "PE Prince Edward Island|QC Quebec|SK Saskatchewan|" +
      "NSW New South Wales|VIC Victoria|QLD Queensland|TAS Tasmania|ACT Australian Capital Territory|NRW North Rhine-Westphalia"
    )
      .split("|")
      .map((entry) => {
        const [code, ...name] = entry.split(" ");
        return [code!.toLowerCase(), folded(name.join(" "))] as const;
      })
  )
);

/** The spellings a search names the place by: its name, and a German name
 *  with its umlauts written out ("duesseldorf"). */
function forms(place: Place): string[] {
  const written = folded(place.name.replace(/ä/gi, "ae").replace(/ö/gi, "oe").replace(/ü/gi, "ue"));
  return [...new Set([folded(place.name), written])].filter((form) => form.length >= 2);
}

/** Whether a search names the place. */
export function namesPlace(search: string, place: Place): boolean {
  const said = ` ${folded(search)} `;
  return forms(place).some((form) => said.includes(` ${form} `));
}

/** "near me", in every supported language at once: the searcher's own
 *  position stands in for a place. */
const NEAR_ME = new RegExp(
  `${EDGE_BEFORE}(?:near ?by|near me|close to me|around me|in my area|in (?:der|meiner) n(?:ä|ae)he(?: von mir)?|bei mir)${EDGE_AFTER}`,
  "giu"
);

export function saysNearMe(search: string): boolean {
  NEAR_ME.lastIndex = 0;
  return NEAR_ME.test(search);
}

/** Whether a search is asked of one place: it names this one, or says
 *  "near me". */
export function isLocalSearch(search: string, place: Place): boolean {
  return namesPlace(search, place) || saysNearMe(search);
}

function tidy(value: string): string {
  return value.replace(/\s+/g, " ").replace(/\s+([,?!.])/g, "$1").trim();
}

/**
 * A search without its place: "emergency plumber austin tx" is "emergency
 * plumber", and so is "emergency plumber near me". What a prompt or a
 * sentence names the service by, before it says the place itself.
 */
export function withoutPlace(search: string, place: Place): string {
  let out = search.replace(NEAR_ME, " ");
  const region = place.region === undefined ? "" : folded(place.region);
  for (const form of forms(place)) {
    // The search's own spelling of the place is found by position: both
    // sides are folded letter for letter where that keeps their length.
    const words = form.split(" ").map((word) => word.split("").map(letterPattern).join("").split("(?:s|ß)(?:s|ß)").join("(?:ss|ß)"));
    // What may follow the name as part of it: its region, or a state's two
    // letters where they close the search ("austin tx").
    const after = `(?:[\\s,]+(?:${region === "" ? "(?!)" : region.split(" ").map(escapeRegExp).join("\\s+")}|[A-Za-z]{2}(?=\\s*$)))?`;
    out = out.replace(new RegExp(`${EDGE_BEFORE}(?:in\\s+)?${words.join("[\\s-]+")}${after}${EDGE_AFTER}`, "giu"), " ");
  }
  const left = tidy(out).replace(/^[\s,–-]+|[\s,–-]+$/g, "");
  return left === "" ? tidy(search) : left;
}

/** One folded letter as the letters it may have been written with. */
function letterPattern(letter: string): string {
  const variants: Record<string, string> = { a: "[aäàáâ]", e: "[eèéêë]", i: "[iìíîï]", o: "[oöòóô]", u: "[uüùúû]", s: "(?:s|ß)", c: "[cç]", n: "[nñ]" };
  return variants[letter] ?? escapeRegExp(letter);
}

/**
 * A search as a local business is measured on it: the service plus the place. One that already
 * names the place stands; "near me" gives way to the place's name; anything else has the name
 * added. Lower case where the search is.
 */
export function localSearch(search: string, place: Place): string {
  const said = tidy(search);
  if (said === "" || namesPlace(said, place)) return said;
  const service = tidy(said.replace(NEAR_ME, " "));
  const name = service === service.toLowerCase() ? place.name.toLowerCase() : place.name;
  return tidy(`${service} ${name}`);
}

// ── What a home page states of where the business is ───────────────────────

/** What a page's structured data says of the business's address: the one
 *  place a site states its town as a field. */
export interface PlaceSignals {
  locality?: string;
  region?: string;
  /** The areas it says it serves (`areaServed`). */
  serves?: readonly string[];
  telephone?: string;
  /** The schema.org type it gives itself: "Plumber", "Restaurant". */
  type?: string;
  /** The address where the structured data gives it as one string
   *  ("12-16 New Station Street\nLeeds, LS15DL") rather than its fields. */
  address?: string;
  /** The page's own description of the business (`<meta name="description">`): one sentence the
   * site chose, which often says the service and the place together. */
  description?: string;
}

function field(html: string, name: string): string {
  const match = new RegExp(`"${name}"\\s*:\\s*(?:"([^"]{2,80})"|\\{[^}]*?"name"\\s*:\\s*"([^"]{2,80})")`, "i").exec(html);
  return text(match?.[1] ?? match?.[2] ?? "", 80);
}

/** schema.org's types for an organisation that is no local business, and
 *  for things that are not a business at all. */
const NOT_A_BUSINESS_TYPE = /^(?:PropertyValueSpecification|Organization|Corporation|WebSite|WebPage|Person|Brand|Product|Article|BlogPosting|BreadcrumbList|ImageObject|SearchAction|ItemList|ListItem|FAQPage|Question|Answer|Offer|PostalAddress|GeoCoordinates|OpeningHoursSpecification|AggregateRating|Review|Rating|ContactPoint|Service|Place|Country|City|State|EntryPoint|ReadAction|SiteNavigationElement|WPHeader|WPFooter|CollectionPage|AboutPage|ContactPage|NGO|EducationalOrganization|OnlineBusiness|OnlineStore)$/;

/** The address fields of a page's structured data, each where it is given. */
export function readPlaceSignals(html: string | null): PlaceSignals {
  if (html === null) return {};
  const serves: string[] = [];
  const served = /"areaServed"\s*:\s*(\[[^\]]{0,600}\]|"[^"]{2,80}"|\{[^}]{0,300}\})/i.exec(html)?.[1] ?? "";
  for (const match of served.matchAll(/"(?:name"\s*:\s*")?([^"@{}[\]:]{2,60})"/g)) {
    const name = text(match[1], 60);
    if (name !== "" && !/^(?:name|City|State|Place|Country|AdministrativeArea|GeoCircle)$/.test(name) && !serves.includes(name)) serves.push(name);
  }
  const telephone = field(html, "telephone") || text(/href="tel:([^"]{6,24})"/i.exec(html)?.[1] ?? "", 24);
  const types = [...html.matchAll(/"@type"\s*:\s*(?:"([A-Za-z]{3,40})"|\[\s*"([A-Za-z]{3,40})")/g)].map((m) => m[1] ?? m[2] ?? "");
  const type = types.find((each) => !NOT_A_BUSINESS_TYPE.test(each));
  const description = text(parseMarkup(html)?.querySelector('meta[name="description" i]')?.getAttribute("content"), 240);
  const locality = field(html, "addressLocality");
  const region = field(html, "addressRegion");
  const address = text(/"address"\s*:\s*"((?:[^"\\]|\\.){4,200})"/i.exec(html)?.[1]?.replace(/\\n/g, ", ") ?? "", 200);
  return {
    ...(locality === "" ? {} : { locality }),
    ...(region === "" ? {} : { region }),
    ...(address === "" ? {} : { address }),
    ...(serves.length === 0 ? {} : { serves: serves.slice(0, 6) }),
    ...(telephone === "" ? {} : { telephone }),
    ...(type === undefined ? {} : { type }),
    ...(description === "" ? {} : { description }),
  };
}

/** schema.org's types for a business with premises that say nothing of
 *  whom it serves: a consultancy with one office marks itself with these. */
const ANY_PREMISES_TYPE = /^(?:LocalBusiness|ProfessionalService|Store)$/;

/**
 * The place a home page states for a business that says it serves it: a town in its address, and
 * either that town among the areas it lists as served, or structured data of a kind carried out
 * where the business is ("Plumber", "Restaurant", "Dentist"). An address under a plain
 * `LocalBusiness` says where the business is and nothing more. `null` where the page states none —
 * which says nothing either way; a pass's market call reads the rest of the site.
 */
export function statedPlace(signals: PlaceSignals): Place | null {
  const place = placeOf(signals.locality, signals.region);
  if (place === null) return null;
  const served = (signals.serves ?? []).some((area) => namesPlace(area, place));
  const inPerson = signals.type !== undefined && !ANY_PREMISES_TYPE.test(signals.type);
  return served || inPerson ? place : null;
}

// ── Where a free pass measures ───────

/** Which evidence named the town a free pass measures in, strongest first:
 *  the structured address (`statedPlace`); a business's structured
 *  `areaServed` with no address; a structured address written as one
 *  string; the home page's own words, read by the profile call. */
export const PLACE_FROM = ["address", "area_served", "address_text", "page_text"] as const;

export type PlaceFrom = (typeof PLACE_FROM)[number];

/** A town the home page's structured data may name, and what named it.
 *  Only `address` stands as read; the others stand once the search
 *  vendor's list of the country's towns holds them. */
export interface PlaceCandidate {
  place: Place;
  from: Exclude<PlaceFrom, "page_text">;
}

/** "12-16 New Station Street, Leeds, LS15DL" or "500 W 2nd St, Austin, TX
 *  78701": the town is the last part with no digit that is not a region's
 *  short code, and a short code beside a postcode is its region. */
/** A country's names, folded: never a town. */
const COUNTRY_NAMES = new Set(Object.values(COUNTRIES).flatMap((country) => [country.location, ...country.names].map(folded)));

export function townOfAddress(address: string): Place | null {
  const parts = address.split(/[\n,]+/).map((part) => part.replace(/\s+/g, " ").trim()).filter((part) => part !== "");
  let region: string | undefined;
  let town: string | undefined;
  for (const part of parts.slice(1).filter((each) => !COUNTRY_NAMES.has(folded(each)))) {
    const letters = part.replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\d+(?:-\d+)?/gi, "").trim();
    if (/^[A-Z]{2}$/.test(letters)) region = letters;
    else if (!/\d/.test(part) && /\p{L}{2}/u.test(part) && part.split(" ").length <= 4) town = part;
    else if (/\d/.test(part) && letters !== "" && /^\p{L}[\p{L}\s.'’-]*$/u.test(letters) && letters.split(" ").length <= 3) town ??= letters;
  }
  return town === undefined ? null : placeOf(town, region);
}

/** The towns the home page's structured data names, in the order of the evidence. `statedPlace`
 * still decides what the report states for setup; a free pass reads further. */
export function placeCandidates(signals: PlaceSignals): PlaceCandidate[] {
  const out: PlaceCandidate[] = [];
  const stated = statedPlace(signals);
  if (stated !== null) out.push({ place: stated, from: "address" });
  if (signals.type === undefined) return out;
  for (const area of signals.serves ?? []) {
    const place = placeOf(area, signals.region);
    if (place !== null) out.push({ place, from: "area_served" });
  }
  const written = signals.address === undefined ? null : townOfAddress(signals.address);
  if (written !== null) out.push({ place: written, from: "address_text" });
  return out;
}

/** A page's question as a buyer in the place would ask it: "… in Austin?"
 *  where the question names no place and does not say "near me". */
export function askedIn(question: string, place: Place | undefined): string {
  if (place === undefined || isLocalSearch(question, place)) return question;
  const said = question.trim();
  const body = said.replace(/\s*\?+$/, "");
  return `${body} in ${place.name}${body.length < said.length ? "?" : ""}`;
}
