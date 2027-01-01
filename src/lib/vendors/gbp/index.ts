// A founder's own Google Business Profile, under the access they gave. Google offers no read-only permission for it, so the
// promise that we never change one is kept here: `get` is this file's only way out, and it sends no other method. Every call is free.
// Nothing read is stored or logged by this file, and a value not understood is left out, never guessed.
import { OWN_FACTS } from "@/lib/config/constants";
import { hoursOfSpans } from "@/lib/site-profile/knowledge/hours";
import { googleCaller, json, success, type GscAccess, type GscRefusal, type GscSend, type GscStep } from "../gsc";

const API = "https://mybusinessbusinessinformation.googleapis.com/v1";
/** Google's most a page, and the pages asked for: more profiles than one founder's business has. */
const PAGE_SIZE = "100", PAGES = 10;
const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

/** A profile the account holds, as a founder tells it from another. */
export interface ProfileName {
  id: string;
  name: string;
  town: string;
  website: string | null;
}

/** What a profile says of the business; an empty one is not on it. */
export interface ProfileFacts {
  /** A line for each set of hours. */
  hours: string;
  area: string;
  services: readonly string[];
  phone: string;
  address: string;
}

type Node = Record<string, unknown>;
const nodeOf = (value: unknown): Node => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Node) : {});
const nodesOf = (value: unknown): Node[] => (Array.isArray(value) ? value.map(nodeOf) : []);
const textOf = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

const placesOf = (location: Node): string[] => nodesOf(nodeOf(nodeOf(location.serviceArea).places).placeInfos).map((place) => textOf(place.placeName)).filter((name) => name !== "");

/** The areas on one line, as many whole places as the customer's own line keeps: a longer one would be cut inside a name on Save. */
function areaOf(places: readonly string[]): string {
  const between = places.some((place) => place.includes(",")) ? "; " : ", ";
  let line = "";
  for (const place of places) {
    const longer = line === "" ? place : `${line}${between}${place}`;
    if (longer.length > OWN_FACTS.LINE_CHARS) break;
    line = longer;
  }
  return line;
}

const isProfileId = (id: string): boolean => /^locations\/[\w-]+$/.test(id);

/** The regular hours, whole or not at all: wrong hours are worse than none. */
function hoursOf(location: Node): string {
  const time = (value: unknown): string | null => {
    const { hours = 0, minutes = 0 } = nodeOf(value);
    return typeof hours === "number" && typeof minutes === "number" && hours <= 24 ? `${hours}:${String(minutes).padStart(2, "0")}` : null;
  };
  const spans = nodesOf(nodeOf(location.regularHours).periods).map((period) => {
    const day = DAYS.indexOf(textOf(period.openDay)), until = DAYS.indexOf(textOf(period.closeDay));
    const opens = time(period.openTime), closes = time(period.closeTime);
    if (day < 0 || until < 0 || opens === null || closes === null) return null;
    if (day === until) return parseInt(closes) < parseInt(opens) ? null : { day, opens, closes };
    // Past midnight into the next morning is still the day it opened on; anything longer is not one day's hours.
    const overnight = until === (day + 1) % 7 && parseInt(closes) <= parseInt(opens);
    return overnight ? { day, opens, closes: closes === "0:00" ? "24:00" : closes } : null;
  });
  const whole = spans.filter((span) => span !== null);
  return whole.length < spans.length ? "" : hoursOfSpans(whole).join("\n");
}

/** An address on one line, its postcode where its country writes it. */
function addressOf(location: Node): string {
  const address = nodeOf(location.storefrontAddress), country = textOf(address.regionCode);
  const [town, state, code] = [address.locality, address.administrativeArea, address.postalCode].map(textOf) as [string, string, string];
  const last = ["US", "CA", "AU"].includes(country) ? [town, [state, code].filter(Boolean).join(" ")] : ["GB", "IE"].includes(country) ? [town, code] : [[code, town].filter(Boolean).join(" ")];
  return [...(Array.isArray(address.addressLines) ? address.addressLines.map(textOf) : []), ...last].filter((part) => part !== "").join(", ");
}

/** One Business Profile client, for one founder's access. */
export function profileClient(access: GscAccess, send?: GscSend, onRefused?: (refusal: GscRefusal) => void) {
  const call = googleCaller(access, send, onRefused);
  async function get(step: GscStep, path: string, query: [string, string][]): Promise<Node | null> {
    const outcome = await call(step, `${API}/${path}?${new URLSearchParams(query).toString()}`, "GET");
    const body = outcome === null || !success(outcome) ? null : json(outcome);
    return typeof body === "object" ? (body as Node | null) : null;
  }

  /** The services by name: one the founder typed carries its own, one picked from Google's list is named by its category. */
  async function servicesOf(location: Node): Promise<string[]> {
    const items = nodesOf(location.serviceItems), picked = (item: Node): string => textOf(nodeOf(item.structuredServiceItem).serviceTypeId);
    const held = nodeOf(location.categories), categories = [nodeOf(held.primaryCategory), ...nodesOf(held.additionalCategories)].map((category) => textOf(category.name)).filter((name) => name !== "");
    const named = new Map<string, string>();
    if (items.some((item) => picked(item) !== "") && categories.length > 0) {
      const read = await get("services", "categories:batchGet", [...categories.map((name): [string, string] => ["names", name]), ["languageCode", textOf(location.languageCode) || "en"], ["view", "FULL"]]);
      for (const type of nodesOf(read?.categories).flatMap((category) => nodesOf(category.serviceTypes))) named.set(textOf(type.serviceTypeId), textOf(type.displayName));
    }
    const names = items.map((item) => textOf(nodeOf(nodeOf(item.freeFormServiceItem).label).displayName) || (named.get(picked(item)) ?? ""));
    return [...new Set(names.filter((name) => name !== ""))];
  }

  return {
    /** The profiles the account holds, those of its groups too; `null` where Google did not answer. */
    async profiles(): Promise<ProfileName[] | null> {
      const held: ProfileName[] = [];
      let next = "";
      for (let page = 0; page < PAGES; page += 1) {
        const read = await get("profiles", "accounts/-/locations", [["readMask", "name,title,websiteUri,storefrontAddress,serviceArea"], ["pageSize", PAGE_SIZE], ...(next === "" ? [] : [["pageToken", next] as [string, string]])]);
        if (read === null) return null;
        for (const location of nodesOf(read.locations)) {
          const id = textOf(location.name);
          if (isProfileId(id)) held.push({ id, name: textOf(location.title), town: textOf(nodeOf(location.storefrontAddress).locality) || (placesOf(location)[0] ?? ""), website: textOf(location.websiteUri) || null });
        }
        next = textOf(read.nextPageToken);
        if (next === "") break;
      }
      return held;
    },
    /** What one profile says; `null` where Google did not answer, or no longer shows it to this account. */
    async facts(id: string): Promise<ProfileFacts | null> {
      const location = isProfileId(id) ? await get("profile", id, [["readMask", "languageCode,phoneNumbers,categories,storefrontAddress,regularHours,serviceArea,serviceItems"]]) : null;
      if (location === null) return null;
      return {
        hours: hoursOf(location),
        area: areaOf(placesOf(location)),
        services: await servicesOf(location),
        phone: textOf(nodeOf(location.phoneNumbers).primaryPhone),
        address: addressOf(location),
      };
    },
  };
}
