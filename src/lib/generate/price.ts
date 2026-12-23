// A stated price in text, the one pattern every reader of pages and claims shares.
const PRICE = /[$€£¥]\s?\d|\d\s?(?:[$€£¥]|(?:usd|eur|euros?|gbp)\b)/;

export const PRICE_RE = new RegExp(PRICE, "i");
/** A price, or the word that says there is none to pay. */
export const PRICE_OR_FREE_RE = new RegExp(`${PRICE.source}|\\bfree\\b`, "i");
