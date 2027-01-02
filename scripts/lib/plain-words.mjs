// The plain-words standard as code: one parser for the copy registry, read by
// scripts/hygiene.mjs. No dependencies.
// docs/SPEC.md §0 Plain words holds the rules this counts.

export const LIMITS = { sentence: 15, heading: 6, paragraph: 2 };
// Owner ruling 2026-12-05 (#3695): the compare index title, and its title tag, may run to seven words.
// Website Setup's title is the owner's pick of 2027-01-02.
// The free first page asks for the address in its field's own question, which is that screen's heading.
/** @type {Readonly<Record<string, number>>} */
export const LONG_TITLES = Object.freeze({ "compare.title": 7, "meta.compare.title": 7, "website.title": 7, "flow.email.title": 10 });

// One entry per match: the key, its value, and where the value's literal sits in the file.
export const ENTRY_RE = /"([\w$.-]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
export const TITLE_KEY = /\.(title|heading|subject)(\.\d+)?$/;

// Owner-only screens and the German hosted partition are never customer copy in this sense.
export const EXEMPT_FILES = /^(?:review|ops)\.ts$|^de\//;
// Text on a customer's own pages (rule 12), the AI engine names, and the legal wording the lawyer owns.
export const EXEMPT_KEYS = [
  /^hosted\./,
  /^body\./,
  /^fact\./,
  /^ai-answers\.engine\./,
  /^legal\..*\.body$/,
  /^legal\.withdraw\./,
  /^offer\.start(?:\.priced)?$/,
];

/** Each retired name, and the pattern that finds it. Zero tolerance wherever a customer reads. */
export const RETIRED = [
  { name: "AI Visibility", pattern: /\bAI Visibility\b/i },
  { name: "Measure again", pattern: /\bMeasure again\b/i },
  { name: "re-measure", pattern: /\bre-measure/i },
  { name: "top ten", pattern: /\btop ten\b/i },
  { name: "top 20", pattern: /\btop 20\b/i },
  // SPEC §0, 2026-10-15 (#1444): Visibility Score, Readiness, Content and competitors replaced these.
  { name: "Discoverability Score", pattern: /\bDiscoverability Score\b/i },
  { name: "findability", pattern: /\bfindability\b/i },
  { name: "Foundations", pattern: /\bFoundations\b/i },
  { name: "Answerability", pattern: /\bAnswerability\b/i },
  { name: "rival(s)", pattern: /\brivals?\b/i },
  // AI mentions or links, never names, cites or quotes; no Listed rung. Plain "named" and "listed" stay legal.
  { name: "Start free", pattern: /\bStart free\b/i },
  { name: "cited", pattern: /\bcited\b/i },
  { name: "Listed", pattern: /\bListed\b/ },
  { name: "Listed", pattern: /\blisted (in|on|by) (Google|Bing)\b/i },
  { name: "named by AI", pattern: /\bnamed (by|in) (AI|ChatGPT|Gemini|Perplexity|an AI|AI answers?)\b/i },
  { name: "named by AI", pattern: /\bNamed by\b/ },
  { name: "quoted by AI", pattern: /\bquoted (by|in) (AI|ChatGPT|Gemini|Perplexity|an AI|AI answers?)\b/i },
  { name: "quoted by AI", pattern: /\bQuoted by\b/ },
  // A stopped topic is dropped for good. "Write it again" on a held page stays.
  { name: "write this one again", pattern: /\b(write this one again|ask us to write)\b/i },
  // The Terms' old claims: a daily page, a zero window and a one-click cancel.
  { name: "a page every day for your site", pattern: /\ba page every day for your site\b/i },
  { name: "from none", pattern: /\bfrom none\b/i },
  { name: "in one click:", pattern: /\bin one click:/i },
  // Up to 7 pages a week, and a week may skip a day: no daily pace and no daily ceiling.
  { name: "Publishing daily", pattern: /\bPublishing daily\b/i },
  { name: "one page a day", pattern: /\bone page a day\b/i },
  { name: "at most one a day", pattern: /\bat most one a day\b/i },
  { name: "daily pages", pattern: /\bdaily pages?\b/i },
  { name: "daily at", pattern: /\bdaily at\b/i },
  { name: "Opted out", pattern: /\bOpted out\b/i },
  // Only week 1 is emailed first; competitors are watched weekly; cancelling runs through Settings.
  { name: "We email each page first", pattern: /\bWe email each page first\b/i },
  { name: "Emailed before it goes live", pattern: /\bEmailed before it goes live\b/i },
  { name: "after we email it", pattern: /\bafter we email it\b/i },
  { name: "Cancel in one click", pattern: /\bCancel in one click\b/i },
  { name: "competitors checked", pattern: /\bcompetitors\b[^.]{0,20}\bchecked\b/i },
  // Rule 4 words with no hit left. A SOFT word moves here in the change that removes its last hit.
  { name: "prompt", pattern: /\bprompts?\b/i },
  // The library and comparison boards name vendors' tools, in their own capitals, which are no word of ours.
  { name: "keyword", pattern: /\bkeywords?\b/i, except: /\bKeywords? (?:Gap|Explorer|Research)\b/g },
  { name: "veto", pattern: /\bveto(?:es|ed)?\b/i },
  { name: "derivation", pattern: /\bderivations?\b/i },
  // An update of a live page promises no ranking, no reward and no crawl (seo-master, 2026-11-05).
  { name: "boost", pattern: /\bboost/i },
  { name: "rank higher", pattern: /\brank(?:s|ing)? higher\b/i },
  { name: "more visible", pattern: /\bmore visible\b/i },
  { name: "more traffic", pattern: /\bmore traffic\b/i },
  { name: "Google rewards", pattern: /\bGoogle (?:rewards|loves)\b/i },
  { name: "AI prefers", pattern: /\bAI prefers\b/i },
  { name: "just as good", pattern: /\b(?:just as good|as much as|better than)\b/i },
  { name: "sooner", pattern: /\b(?:sooner|faster results)\b/i },
  { name: "freshness", pattern: /\b(?:freshness|fresh content ranks)\b/i },
  // The privacy notice must name IndexNow as a recipient of page addresses; claiming it as a reward stays retired.
  { name: "lastmod", pattern: /\b(?:lastmod|IndexNow|re-?crawl)/i, except: /\bIndexNow(?=, the address-submission service| receive only| also each site)/g },
  { name: "improved your rankings", pattern: /\bimproved your rankings?\b/i },
  // Two prices and no ladder (SPEC §1 *Two prices*): the second sale is gone.
  { name: "Kickstart", pattern: /\bKickstart\b/i },
];

/** Rule 4 words that still have hits: counted by the ratchet, never banned outright yet. */
export const SOFT = [
  { name: "SEO", pattern: /\bSEO\b/ },
  { name: "index", pattern: /\bindex(?:ed|ing|es)?\b/i },
  { name: "crawl", pattern: /\bcrawl/i },
  // The DNS steps of setup name the record they ask for.
  { name: "CNAME", pattern: /\bCNAME\b/, allow: /^setup\.(?:zone|dns|destination\.guide)\./ },
  { name: "pass", pattern: /\b(?:deep |weekly |the |a )pass(?:es)?\b/i },
  { name: "re-score", pattern: /\bre-?scor/i },
  { name: "supply", pattern: /\bsupply\b/i },
  { name: "spares", pattern: /\bspares?\b/i },
  { name: "draft", pattern: /\bdrafts?\b/i },
  { name: "opportunity", pattern: /\bopportunit(?:y|ies)\b/i },
  { name: "fetched", pattern: /\bfetch(?:ed|es|ing)?\b/i },
];

// A button or link names its act, a verb and its object: a key ending in a press segment, or one under action/cta.
export const PRESS_KEY = /(?:\.(?:action|submit|cta|button)|\.(?:action|cta)\.(?!lead$)[\w$-]+)$/;
// The verbs a press may open with. A button with a new verb adds it here, so a reviewer sees it.
export const PRESS_VERBS = new Set([
  "add", "ask", "check", "choose", "confirm", "connect", "continue", "do", "edit", "email", "finish", "get", "look", "open", "pause", "preview", "put", "read",
  "reconnect", "resume", "save", "scan", "see", "send", "show", "sign", "start", "stop", "tell", "turn", "update", "use", "view", "write",
]);

// A press the owner named themself, counted by no verb rule (owner 2026-11-14, issue 2685).
export const OWNER_NAMED_PRESSES = new Set(["chrome.cta.app"]);

export function isExempt(key, file = "") {
  return EXEMPT_FILES.test(file) || EXEMPT_KEYS.some((re) => re.test(key));
}

/** The entries of one key file's source text. `start`/`end` bound the value's literal, quotes excluded. */
/**
 * @param {string} source
 * @returns {{ key: string, value: string, start: number, end: number }[]}
 */
export function entries(source) {
  const out = [];
  for (const m of source.matchAll(ENTRY_RE)) {
    const [whole, key = "", raw = ""] = m;
    const start = m.index + whole.length - raw.length - 1;
    out.push({ key, value: JSON.parse(`"${raw}"`), start, end: start + raw.length });
  }
  return out;
}

/** Each key two partitions define: the registry spreads them, so the later value would silently win. */
export function duplicateKeys(files) {
  const where = new Map();
  const out = [];
  for (const { name, source } of files) {
    for (const { key } of entries(source)) {
      if (where.has(key) && where.get(key) !== name) out.push(`copy key "${key}" is defined in both ${where.get(key)} and ${name}`);
      else where.set(key, name);
    }
  }
  return out;
}

const SLOT = "\u0001";
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs|approx|No)\.$/;

/** A slot and an owner placeholder are one word each; Markdown marks and the brand suffix are none. */
export function normalise(text) {
  return text
    .replace(/\{[\w$.-]+\}/g, SLOT)
    .replace(/\[\[[^\]]*\]\]/g, SLOT)
    .replace(/\*\*/g, "")
    .replace(/\s*[·|]\s*ReachKit\s*$/u, "");
}

export function paragraphs(text) {
  return normalise(text)
    .split("\n")
    .map((line) => line.replace(/^\s*(?:#+|[-*]|\d+\.)\s+/, "").trim())
    .filter((line) => /[\p{L}\p{N}\u0001]/u.test(line));
}

/** A sentence ends at . ! ? … before a capital, digit, quote, bracket, euro or slot; never after an abbreviation. */
export function sentences(paragraph) {
  const out = [];
  for (const piece of paragraph.split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“‘'(€\u0001])/u)) {
    if (out.length > 0 && ABBREVIATION.test(out[out.length - 1])) out[out.length - 1] += ` ${piece}`;
    else out.push(piece);
  }
  return out.filter((s) => /[\p{L}\p{N}\u0001]/u.test(s));
}

export function wordCount(text) {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}\u0001]/u.test(w)).length;
}

/**
 * What one string breaks: `sentence` over 15 words, `paragraph` over 2 sentences, `heading` over 6 words,
 * each SOFT `word`, and a `press` key that does not open with a listed verb and its object. An aria string is a spoken list, so it skips the paragraph rule.
 */
/**
 * @param {string} text
 * @param {{ key?: string, heading?: boolean }} [options]
 * @returns {{ rule: "sentence" | "paragraph" | "heading" | "word" | "press", n?: number, word?: string }[]}
 */
export function violations(text, { key = "", heading = false } = {}) {
  const out = [];
  if (heading) {
    const n = wordCount(normalise(text));
    if (n > (LONG_TITLES[key] ?? LIMITS.heading)) out.push({ rule: "heading", n });
  } else {
    const aria = key.includes(".aria");
    for (const p of paragraphs(text)) {
      const ss = sentences(p);
      if (!aria && ss.length > LIMITS.paragraph) out.push({ rule: "paragraph", n: ss.length });
      for (const s of ss) {
        const n = wordCount(s);
        if (n > LIMITS.sentence) out.push({ rule: "sentence", n });
      }
    }
  }
  if (PRESS_KEY.test(key) && !OWNER_NAMED_PRESSES.has(key)) {
    const said = normalise(text).trim();
    if (!PRESS_VERBS.has(said.split(/\s+/)[0]?.toLowerCase() ?? "") || wordCount(said) < 2) out.push({ rule: "press" });
  }
  const words = text.replace(/\{[\w$.-]+\}/g, " ");
  for (const soft of SOFT) if (soft.pattern.test(words) && !soft.allow?.test(key)) out.push({ rule: "word", word: soft.name });
  return out;
}

/** The retired name a text uses, if any. A `{slot}` is a value, never read as a word. */
export function retiredIn(text) {
  const words = text.replace(/\{[\w$.-]+\}/g, " ");
  return RETIRED.find((retired) => retired.pattern.test(retired.except ? words.replace(retired.except, " ") : words))?.name;
}

/** Each value that uses a retired name, and each title over its words or with an em-dash. */
export function namingFindings(files) {
  return files.flatMap(({ source }) => entries(source).flatMap(({ key, value }) => {
    const retired = retiredIn(value);
    const long = TITLE_KEY.test(key) && (value.includes("—") || violations(value, { key, heading: true }).some((v) => v.rule === "heading"));
    return [...(retired ? [`copy key "${key}" uses the retired name "${retired}"`] : []), ...(long ? [`copy key "${key}" is a title over its words, or with an em-dash`] : [])];
  }));
}

/**
 * Violations per key file, exempt keys and files left out. `name` is relative to keys/.
 * @param {{ name: string, source: string }[]} files
 */
export function keyFileCounts(files) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const { name, source } of files) {
    if (EXEMPT_FILES.test(name)) continue;
    const file = name.replace(/\.ts$/, "");
    counts[file] = 0;
    for (const { key, value } of entries(source)) if (!isExempt(key, name)) counts[file] += violations(value, { key }).length;
  }
  return counts;
}
