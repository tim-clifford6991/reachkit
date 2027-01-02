// SPEC §3 — the names a business is offered, made from what it typed: no lookup here, and no name it could not buy from us.
import { NAME_ENDINGS } from "@/lib/config/constants";
import { spellings } from "@/lib/spelling";

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** What a company is, not what it is called. */
const LEGAL = /(?<![\p{L}\p{N}])(?:gmbh(?: & co\.? kg)?|ug|ltd|limited|llc|inc|plc|e\.? ?k\.?)(?![\p{L}\p{N}])\.?/giu;

/** One word as a web address spells it: umlauts the German way, other accents dropped. */
const spelled = (word: string): string => (spellings(word).at(-1) ?? "").replace(/[^a-z0-9]/g, "");

const wordsOf = (text: string, and: string): string[] => text.replace(/&|\+/g, ` ${and} `).replace(/['’.]/g, "").split(/[^\p{L}\p{N}]+/u).map(spelled).filter((word) => word !== "");

const SOLD: ReadonlySet<string> = new Set(NAME_ENDINGS);

/** The exact names looked up for a business, the likeliest first: its own, then with its town, each in the best-known ending before any in the next. */
export function namesFor(a: { business: string; place: string | null; language: string }): readonly string[] {
  const and = a.language === "de" ? "und" : "and";
  const own = wordsOf(a.business.replace(LEGAL, " "), and), business = own.length === 0 ? wordsOf(a.business, and) : own;
  if (business.length === 0) return [];
  const town = wordsOf((a.place ?? "").split(",")[0]!, and).join(""), name = business.join("");
  const stems = [name, ...(town === "" || name.includes(town) ? [] : [`${name}-${town}`, `${name}${town}`]), business.join("-")].filter((stem) => LABEL.test(stem));
  // `.cafe` is offered to a café alone; anyone may still type it.
  const endings = NAME_ENDINGS.filter((ending) => ending !== "cafe" || /cafe|coffee|kaffee/.test(name));
  return [...new Set(endings.flatMap((ending) => stems.map((stem) => `${stem}.${ending}`)))];
}

/** A typed name as the exact names to look up: itself, or each ending we sell where it has none. */
export function typedNames(typed: string): { names: readonly string[] } | { ending: string } | "letters" {
  const host = typed.normalize("NFC").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/\s+/g, "").replace(/\.+$/, "");
  const dot = host.indexOf("."), stem = dot === -1 ? host : host.slice(0, dot), ending = dot === -1 ? null : host.slice(dot + 1);
  const label = stem.split("-").map((part) => (/[^\p{L}\p{N}]/u.test(part) ? "?" : (spellings(part).at(-1) ?? ""))).join("-");
  if (!LABEL.test(label)) return "letters";
  if (ending === null) return { names: NAME_ENDINGS.map((each) => `${label}.${each}`) };
  return SOLD.has(ending) ? { names: [`${label}.${ending}`] } : { ending: `.${ending}` };
}

/** Whether we sell this exact name's ending, and it is a name at all. */
export const isSellable = (name: string): boolean => {
  const read = typedNames(name);
  return typeof read === "object" && "names" in read && read.names.length === 1 && read.names[0] === name;
};
