// A stated price in text, the one pattern every reader of pages and claims shares.
const PRICE = /[$€£¥]\s?\d|\d\s?(?:[$€£¥]|(?:usd|eur|euros?|gbp)\b)/;

export const PRICE_RE = new RegExp(PRICE, "i");
/** A price, or the word that says there is none to pay. */
export const PRICE_OR_FREE_RE = new RegExp(`${PRICE.source}|\\bfree\\b`, "i");

/** One amount with its currency, as a page writes it. */
export const AMOUNT_RE = /[$€£¥]\s?\d[\d,.]*\d|[$€£¥]\s?\d|\d[\d,.]*\s?(?:[$€£¥]|(?:usd|euros?|eur|gbp)(?![\p{L}]))/giu;
/** An amount after another number and a joining word is the far end of a range, and no single price. */
export const RANGE_BEFORE_RE = /\d\s*[$€£¥]?\s*(?:[-–]|to|bis|and|und)\s*$/iu;
/** Words that mark an amount as not what is paid now: a former price, a saving, or a limit or an estimate. */
export const NOT_NOW_BEFORE_RE = /(?<![\p{L}])(?:(?:was|were|previously|originally|normally|save|saving|statt|vorher|früher|ursprünglich|spare|sparen)(?:\s+(?:up to|bis zu))?|up to|bis zu|at most|höchstens|max(?:imum|imal)?|under|unter|less than|weniger als|over|über|more than|mehr als|around|about|approx(?:imately)?|ca\.?|circa|etwa|rund)\s*$/iu;
export const NOT_NOW_AFTER_RE = /^\s*(?:off|discount|less|rabatt|günstiger|weniger|(?:\/\s*\p{L}+\s+)?(?:free\s+)?credits?)(?![\p{L}])/iu;
export const FROM_BEFORE_RE = /(?<![\p{L}])(?:(?:starts?|starting)\s+(?:at|from)|from|ab)(?:\s+(?:just|only|as little as|nur|schon))?\s*$/iu;
/** The units a price is charged by, in every supported language, and the words that join one to its amount. */
export const UNIT = "hour|hr|day|night|week|month|mon|mo|year|yr|user|seat|person|visit|site|page|bag|item|lesson|call-?out|kg|loaf|stunde|std|tag|nacht|woche|monat|jahr|nutzer|platz|besuch|seite|stück|behandlung";
export const BY = "per|pro|je|im|an?|und", EVERY = "monthly|yearly|annually|monatlich|jährlich";
export const PER_RE = new RegExp(String.raw`^(?:(?:\s*\/\s*|\s*,?\s+(?:${BY})\s+)(?:${UNIT})(?![\p{L}])|\s+(?:${EVERY})(?![\p{L}]))*`, "iu");
export const MONTH_RE = /^(?:mo|mon|month|monthly|monat|monatlich)$/i, YEAR_RE = /^(?:yr|year|yearly|annually|jahr|jährlich)$/i;

/** A price a page says is gone is not one the product charges. */
export const RETIRED_RE = /\b(?:retired|discontinued|no longer|sunset|withdrawn|eingestellt|nicht mehr)\b/i;
const TAX = String.raw`(?:VAT|GST|(?:sales )?tax(?:es)?|MwSt|USt|Mehrwertsteuer|Umsatzsteuer)`, NOT = String.raw`(?:\p{L}+\s+not|\p{L}+n[’']t|not|never|nicht|nie)`;
/** What a page says of tax beside a price, with its "not": "excluding tax", "do not yet include VAT", "VAT is not included", "inkl. 19 % MwSt", "keine MwSt". */
export const TAX_RE = new RegExp(String.raw`(?<!\p{L})(?:(?:${NOT}\s+(?:\p{L}+\s+)?)?(?:incl|excl|inkl|exkl|zzgl|plus|before|without|ohne|keine|\+)\p{L}*\.?\s*(?:\d[\d.,]*\s?%\s*)?${TAX}|${TAX}\.?(?:\s+(?:is|are|ist|sind)(?:\s+\p{L}+)?|\s+(?:not|nicht))?\s+(?:incl|excl|inkl|exkl)\p{L}*)(?![\p{L}-])`, "iu");
