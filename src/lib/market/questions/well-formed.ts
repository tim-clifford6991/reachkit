// SPEC §6 — a search nobody would type as it stands is never measured and never planned, in any
// market.
//
// The customer panel's passes measured and planned searches that are not
// searches: "best bakery near me near me", "chartered accountant vs",
// "temporarytattoos.com alternatives" and "abcplumbingaustin alternatives".
// The first two came from the vendor's own keyword lists, with volume; the
// last two were built here, from a rival's domain where its name belonged.
// Four shapes, none of which reads a market's words:
//
//   * a phrase said twice ("near me near me");
//   * a comparison with nothing on one side ("chartered accountant vs");
//   * a web address ("temporarytattoos.com alternatives") — whoever types
//     one is going to that site;
//   * a rival called by its domain's label where that is no word of its
//     name ("abcplumbingaustin" for ABC Home & Commercial Services).
//
// And two from the first free scans of real local businesses, both from the vendor's own keyword
// lists:
//
//   * a directory's padded listing name ("a a a plumbing services", "aaa
//     plumbers"): the letter a said over so a name sorts first;
//   * "near" with nothing it is near ("near coffee shop").
//
// And one that reads the site's own stored searches: a how-to with no verb ("how to drain cleaning
// services"), where what follows is a thing those searches name.
//
// Pure: no context, no clock, no I/O, and no import — the setup screen
// reaches the selection that reads this, in the browser.
import { hostOf } from "@/lib/host";
import { spelledAlike, spellings } from "@/lib/spelling";

export type Malformed = "repeated_phrase" | "empty_comparison" | "web_address" | "domain_for_name" | "padded_name" | "dangling_near" | "how_to_a_name";

/** A rival as these rules read it. */
export interface NamedRival {
  name: string;
  domain: string;
  searchNames?: readonly string[];
}

/** Lower case, accents kept, punctuation to spaces. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

const DANGLING = /^(?:vs|versus)\b|\b(?:vs|versus|or|and|than|compared to|alternatives? to|instead of)$/;

/** A phrase of two words or more said again straight after itself: "near
 *  me near me". One word said over is not judged — a name may be ("bora
 *  bora") — and neither is a phrase both sides of a comparison share
 *  ("plumber near me vs electrician near me"). */
function saysAPhraseTwice(words: readonly string[]): boolean {
  for (let size = 2; size * 2 <= words.length; size++) {
    for (let i = 0; i + size * 2 <= words.length; i++) {
      const again = words.slice(i, i + size).every((word, k) => word === words[i + size + k]);
      if (again && new Set(words.slice(i, i + size)).size > 1) return true;
    }
  }
  return false;
}

/** A listing name padded to sort first in a directory: "a" said twice running, or a word that opens
 * with "aaa". */
function paddedName(words: readonly string[]): boolean {
  return words.some((word, i) => (word === "a" && words[i + 1] === "a") || /^a{3,}/.test(word));
}

/** "near" at the start with no "me" after it, or at the end. */
const DANGLING_NEAR = /^near\b(?! me\b)|\bnear$/;

/** The endings a site's address most often has: the generic ones, and the
 *  countries a site's buyers are most often in. A closed list, so it
 *  under-reports: an address under an ending not here is left alone. */
const ADDRESS_ENDING =
  /\.(?:com|net|org|io|co|ai|app|dev|info|biz|shop|store|online|site|tech|xyz|me|tv|eu|us|uk|de|fr|es|it|nl|ca|au|ch|at|se|no|dk|ie|be|pl|in|jp|br|mx|nz|za)$/;
/** A name before the ending shorter than this is as often a technology as
 *  a site ("asp.net", "vb.net"), and is left alone. */
const ADDRESS_MIN_LABEL = 4;

/** The token as a web address's parts, or `null` where it is not one. */
function addressOf(token: string): { label: string } | null {
  const bare = token.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/^www\./, "");
  if (!/^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u.test(bare) || !ADDRESS_ENDING.test(bare)) return null;
  const label = bare.split(".")[0] ?? "";
  return label.length >= ADDRESS_MIN_LABEL ? { label } : null;
}

/** Whether a word of the search is a web address ("acme.com",
 *  "acme.co.uk"). "node.js" is not one. */
function holdsAnAddress(search: string): boolean {
  return search.split(/\s+/).some((token) => addressOf(token) !== null);
}

/**
 * Whether a domain's label is a word a buyer says of the rival: a word of
 * its name, or of a name it is searched under ("calendly", "peec" for Peec
 * AI, "mazars" for Forvis Mazars). A label that closes several words up
 * ("radiantplumbing", "abcplumbingaustin"), or adds to the name
 * ("tryprofound"), is the address and not the name.
 */
export function labelSaysName(rival: NamedRival): boolean {
  const label = hostOf(rival.domain).split(".")[0] ?? "";
  if (label === "") return true;
  // An address is not a name: "boot" is a cut of "Boot.dev", not a word of it.
  const names = [rival.name, ...(rival.searchNames ?? [])].filter((name) => !holdsAnAddress(name));
  return names.some((name) => wordsOf(name).some((word) => spelledAlike(word, label)));
}

const HOW_TO = /^how (?:to|do i|do you|can i|should i) (.+)$/;
/** What a search shows to be a thing: what "what is" or "how to do" is asked of, and what a seller is named for. */
const OF_A_THING = /^(?:what (?:is|are)|how (?:to|do i|do you|can i) (?:do|improve|increase|measure|track|choose|find|get)) (.+)$/;
const SELLER_OF = /^(?:(?:best|top) )?(.+) (?:agency|agencies|compan(?:y|ies)|services?|software)$/;

/** The things `searches` ask about and `names` call the market, as `malformedSearch` compares them. One word is as often a verb ("design"), so two or more. */
export function thingsNamed(searches: readonly string[], names: readonly string[]): ReadonlySet<string> {
  const asked = searches.flatMap((search) => [OF_A_THING, SELLER_OF].flatMap((shape) => shape.exec(wordsOf(search).join(" "))?.[1] ?? []));
  return new Set([...asked, ...names.map((name) => wordsOf(name).join(" "))].filter((thing) => thing.includes(" ")));
}

/** Why a search is not one, or `null` where it is. */
export function malformedSearch(search: string, rivals: readonly NamedRival[] = [], things: ReadonlySet<string> = new Set()): Malformed | null {
  const words = wordsOf(search);
  if (saysAPhraseTwice(words)) return "repeated_phrase";
  if (DANGLING.test(words.join(" "))) return "empty_comparison";
  if (paddedName(words)) return "padded_name";
  if (DANGLING_NEAR.test(words.join(" "))) return "dangling_near";
  if (things.has(HOW_TO.exec(words.join(" "))?.[1] ?? "")) return "how_to_a_name";
  if (holdsAnAddress(search)) return "web_address";
  const said = new Set(words.flatMap(spellings));
  for (const rival of rivals) {
    const label = spellings(hostOf(rival.domain).split(".")[0] ?? "");
    if (label.some((spelling) => spelling.length >= 4 && said.has(spelling)) && !labelSaysName(rival)) return "domain_for_name";
  }
  return null;
}

const NAME_MAX_WORDS = 4;

/**
 * A rival as a search names it: its whole name in lower case, with its accents, else the whole
 * short name buyers search it under, else `null` — never a cut name. A web address is no name
 * ("boot" is not "Boot.dev").
 */
export function comparisonName(rival: NamedRival): string | null {
  const spelt = (text: string): string => text.toLowerCase().replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
  const whole = (said: string): boolean => said !== "" && said.split(" ").length <= NAME_MAX_WORDS && !holdsAnAddress(said);
  return [rival.name, ...(rival.searchNames ?? [])].map(spelt).find(whole) ?? null;
}
