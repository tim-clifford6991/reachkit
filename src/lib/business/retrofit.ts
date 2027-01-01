// The kind of business a stored category names, for a gallery card whose report named none. It
// under-reports: a kind the words do not decide is left unread, never guessed. Pure: no I/O, no clock.
import { BUSINESS_KINDS, type BusinessKind } from "@/lib/market/kinds";
import { isPlaceholder } from "@/lib/measure/placeholder";

/** A trade or firm word that, read alone as the whole of what named the kind, also names a product:
 * a "builder" lays bricks or builds websites, an "agency" is a firm or a marketplace that books
 * others' work. Such a word does not decide the kind on its own. */
const EITHER_WAY = /^(?:builders?|agency|agencies)$/iu;

/** Words that bound a word list, as `KIND_WORDS` bounds its rows. */
function wordsOf(words: string, flags = "iu"): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, flags);
}

/** Explicit signals of how the business is bought, wherever a phrase says
 *  them. Software is a product used, not a service carried out; online is
 *  bought from anywhere; in person is carried out where the customer is. */
const SOFTWARE_SIGNAL = wordsOf("software|saas|software-as-a-service|platforms?|apps?|applications?|api|plugins?|cloud-based|web-based|hosted");
const ONLINE_SIGNAL = wordsOf("online|internet");
const IN_PERSON_SIGNAL = wordsOf(
  "on-?site|on site|in-store|in store|in-person|in person|home visits?|site visits?|near (?:you|me)|call-?outs?|house calls?|walk-ins?|at your (?:home|door|premises)"
);

/**
 * The kind a phrase names, by the words a buyer uses for it. Each row is one
 * kind; a phrase that names several is read by the one it names last, which
 * in English is its head ("accounting software" is software, "software
 * consultancy" a firm). German names a trade inside a compound.
 */
const KIND_WORDS: readonly (readonly [BusinessKind, RegExp])[] = (
  [
    [
      "hospitality",
      "restaurants?|caf[eé]s?|coffee (?:shop|house|bar)s?|espresso bars?|wine bars?|cocktail bars?|pubs?|bistros?|brasserie|diners?|dining|brunch|pizzeria|takeaway|" +
        "hotels?|motels?|hostels?|guest ?houses?|bed and breakfast|b&b|venues?|gaststätte|kneipe",
    ],
    [
      "local-service",
      "plumb\\p{L}*|electricians?|electrical contractors?|roof\\p{L}*|hvac|locksmiths?|mechanics?|auto repair|repair shops?|cleaning services?|cleaners|" +
        "landscap\\p{L}*|gardeners?|removals|movers|decorators?|carpenters?|joinery|handyman|builders?|pest control|dental|dentists?|clinics?|physio\\p{L}*|" +
        "chiropract\\p{L}*|veterinar\\p{L}*|opticians?|salons?|barbers?|hairdressers?|spas?|gyms?|fitness studios?|personal trainers?|" +
        "tattoo (?:studio|parlou?r)s?|friseur\\p{L}*|zahnarzt\\p{L}*|klempner\\p{L}*|sanitär\\p{L}*|elektriker\\p{L}*",
    ],
    [
      "shop",
      "shops?|online stores?|retail|retailers?|e-?commerce|boutiques?|bakery|bakeries|florists?|butchers?|direct-to-consumer|" +
        "\\p{L}*bäckerei\\p{L}*|\\p{L}*backwaren|\\p{L}*konditorei\\p{L}*|\\p{L}*metzgerei\\p{L}*",
    ],
    [
      "professional-services",
      "accountants?|accountancy|accounting firms?|bookkeepers?|tax advis[eo]rs?|law firms?|lawyers?|solicitors?|attorneys?|legal services|" +
        "consultants?|consultancy|consultancies|consulting|agency|agencies|architects?|design studios?|financial advis[eo]rs?|professional services|" +
        "steuerberat\\p{L}*|\\p{L}*anwalt\\p{L}*|kanzlei",
    ],
    ["software", "software|saas|apps?|platforms?|api|plugins?|cloud-based|crm|erp|cms"],
    ["creator", "online courses?|courses?|lessons|newsletters?|e-?books?|tutorials|coaching programs?|masterclass(?:es)?"],
  ] as const
).map(([kind, words]) => [kind, wordsOf(words, "giu")] as const);

/** What a phrase is about, before what it is for or where: "software for
 *  restaurants" is software, "plumbers in Austin" plumbers. */
function headPart(text: string): string {
  return text.split(/\s(?:for|in|near|with|to|at|from|by)\s/iu)[0] ?? text;
}

/** The kind a stored category names by its head. A word that is a trade or a product ("builder") decides it only where the phrase says the
 *  business meets its customers in person, and no software, platform, app or online signal outweighs that; else the kind is unread. */
export function kindNamedBy(category: string): BusinessKind | null {
  if (category === "" || isPlaceholder(category)) return null;
  const head = headPart(category);
  const found = KIND_WORDS.flatMap(([kind, words]) => [...head.matchAll(words)].map((match) => ({ kind, word: match[0], start: match.index, end: match.index + match[0].length })));
  // A word inside a longer phrase of another row is that phrase's: the "shop" of "coffee shop" names no shop.
  const words = found.filter((one) => !found.some((other) => other !== one && other.start <= one.start && other.end >= one.end && other.end - other.start > one.end - one.start));
  const last = words.reduce<(typeof words)[number] | null>((best, one) => (best === null || one.end > best.end ? one : best), null);
  if (last === null) return null;
  if (!EITHER_WAY.test(last.word)) return last.kind;
  const { inPerson, placed } = BUSINESS_KINDS[last.kind];
  const sold = SOFTWARE_SIGNAL.test(category) || ONLINE_SIGNAL.test(category);
  return IN_PERSON_SIGNAL.test(category) && placed && !(sold && inPerson) ? last.kind : null;
}
