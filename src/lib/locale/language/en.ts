// src/lib/locale/language/en.ts — English (SPEC §6). The US English words and templates.
import { TITLE } from "@/lib/config/constants";
import { EN_PROMPTS } from "./prompts/en";
import type { LanguagePack } from "./types";

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
}

/** Whether the thing asked about, before its "for …" or "in …", is more than one: "ai tools for shops", not "service for shops". */
function many(thing: string): boolean {
  return /(?:[^s]s|people|men|women|children)$/.test(thing.split(/ (?:for|in|to|of|with|on|near|that) /)[0]!);
}

/** The keyword shapes BUILD §6.7 step 4 names, plus the bare fallback that
 *  makes the template form total — every keyword has one, which is why a
 *  phrasing failure can never remove a question. */
const QUESTIONS: ReadonlyArray<readonly [RegExp, (m: RegExpMatchArray) => string]> = Object.freeze([
  [/^best (.+)$/, (m) => `${many(m[1]!) ? "What are" : "What's"} the best ${m[1]}?`],
  [/^(.+?) (?:vs|versus) (.+)$/, (m) => `${sentenceCase(m[1] ?? "")} or ${m[2]} — which should I pick?`],
  [/^(.+?) alternatives?$/, (m) => `What are the alternatives to ${m[1]}?`],
  [/^top (?:\d+ )?(.+)$/, (m) => `${many(m[1]!) ? "What are" : "What's"} the top ${m[1]}?`],
  [/^how (?:to|do i|can i) (.+)$/, (m) => `How do I ${m[1]}?`],
  [/^what (is|are) (.+)$/, (m) => `What ${m[1]} ${m[2]}?`],
]);

const WORK = "(?:study|survey|report|research|analysis|poll|review|test|data|figures|findings)";
const SAYS = "(?:says|said|states|notes|reports|reported|found|finds|shows|showed|recommends|suggests|advises|warns|tells|calls|writes|puts|measured|concluded|estimates)\\b";
const CREDITS = [
  `\\baccording to (?:(?:the|an?) )?(?:\\p{L}{3,9} )?(?:\\d{4} )?(?:(?:[\\p{L}\\p{N}-]+ ){0,4}${WORK} (?:by|from|of) (?:the )?)?¤`,
  `¤(?:[’']s [\\p{L}\\p{N} -]{1,30})?(?: ?\\([^)]{1,40}\\)|,[^,;]{1,80},| in (?:\\p{L}+ )?\\d{4})? (?:(?:also|itself) )?${SAYS}`,
  `¤(?:[’']s)? (?:[\\p{L}\\p{N}-]+ ){0,4}${WORK}\\b[^;]*\\b${SAYS}`,
  `\\b${WORK} (?:[^,;]{1,40} )?(?:by|from|of) (?:the )?¤[^;]*\\b${SAYS}`,
].join("|");

export const EN: LanguagePack = {
  language: "en",
  machine: {
    tells: [
      { pattern: "this-matters", re: /\b(?:(?:why|here(?:'|’)s why) (?:this|it|that) matters|this matters|that matters because)\b/gi },
      { pattern: "more-than", re: /\b(?:is|are|was) (?:far |much |so much )?more than (?:just )?(?:an? |the )?[^.!?;]{2,60}?[,;—–-]+\s*(?:it|they|this)(?:'|’)?(?: is|s| are|re)\b/gi },
      { pattern: "less-more", re: /\bless (?:like |of |about )?[^.!?,;]{2,40}(?:,| and| —| –) (?:and )?more (?:like |of |about )?\b/gi },
      { pattern: "looking-ahead", re: /\b(?:looking ahead|moving forward|going forward|in the years to come)\b/gi },
      { pattern: "serves-as", re: /\b(?:serves?|stands?) as (?:an? |the )|\ba testament to\b/gi },
    ],
    avoid: [
      '"this matters", "why it matters", "here\'s why"',
      '"is more than a …, it is …"',
      '"less X, more Y"',
      '"not X, it\'s Y", "isn\'t just X — it\'s Y", "not only … but also"',
      '"looking ahead", "moving forward"',
      '"serves as", "stands as", "a testament to"',
      'an ending that sums up: "in summary", "in conclusion", "ultimately", "the bottom line", "at the end of the day"',
      'signposting: "let\'s dive in", "here\'s what you need to know", "in this guide", "it\'s worth noting", "when it comes to"',
      '"delve", "tapestry", "landscape", "realm", "leverage", "seamless", "robust", "pivotal", "crucial", "elevate", "unlock", "empower", "harness", "streamline", "game-changer", "cutting-edge"',
      "three items in a row where one or two would do",
      "a label repeated down a list (\"— result:\", \"Why it matters:\")",
    ],
  },
  // The English words are where they always were, beside the code that
  // reads an address: every site may use them.
  pages: { paths: {}, headings: {} },
  shapes: {
    best: "best|top",
    versus: "vs|versus",
    alternatives: "alternatives?",
    price: "pricing|prices?|costs?",
    integration: "integrations?",
    askStart: "how|why",
    pain: "problems?|issues?|errors?|not working|fix|troubleshoot(?:ing)?|broken",
    howToStart: "how (?:to|do|does|can|d[oi] i)",
    solution: "software|tools?|apps?|platforms?|solutions?",
    informationalStart: "what (?:is|are)|why|who|when|where",
    definition: "definitions?|meaning",
    compare: "compare|compared|comparison|reviews?",
    guideStart: "how (?:to|do i|do you|can i|should i)",
    guide: "step by step|steps|set ?up|setup|install|configure|tutorial|checklist|template|troubleshoot(?:ing)?|fix",
    // Where the method is what is asked for: "strategies for a café", never "strategy consultants".
    methods: "(?:strateg(?:y|ies)|tactics|techniques?|methods?|tips(?: and tricks)?|best practices?|ways?(?= (?:to|of) ))(?= (?:for|to|of|in|on|with|without|from|by|against|at|when|if|that|as)|$)",
    insights: "news|latest|new in|what changed|changes|updates?|trends?|this (?:year|month|week)",
    documentationStart: "what is|what are|how does|how do",
    documentation: "documentation|docs|reference|explained|meaning|definition|guide|features?|api|integrations?",
    asksPrice: "costs?|prices?|priced|pricing|charges?|how much|value|cheap\\w*|expensive",
    buyingTerms: "refund\\w*|money[- ]back|cancel(?:s|l?ed|l?ing|l?ation)?|(?:lifetime|year|month|day)s?[- ]guarantee|warranty|(?:not|n't) includ\\w*|exclud(?:es|ing) (?:vat|tax|parts|delivery|materials)|deposit|minimum (?:order|term|charge|spend|contract)|no (?:minimum|contract|call[- ]out)|(?:call[- ]out|delivery|cancellation|late|setup|extra) (?:fees?|charges?)|surcharge",
    offerTerms: "(?:free|same[- ]day|next[- ](?:working[- ])?day|\\d+[- ]day|express|tracked)(?: [\\p{L}-]+){0,3} (?:delivery|shipping|postage|dispatch)|(?:free|next[- ]day)[- ](?:delivery|shipping)|(?:delivery|shipping|dispatch) (?:is )?(?:free|within|in \\d|on orders|over)|deliver(?:ed|s)? (?:free|within|in \\d|(?:the )?(?:next|same) (?:working )?day)|\\d+ ?% (?:off|discount)|discounts?|save \\d+ ?%|(?:credit|payment) terms|invoic(?:e|ed|es|ing)|(?:next|same)[- ]day (?:response|call[- ]?out|service)",
    tradeSection: "(?:for )?(?:business(?:es)?|trade|offices?|workplaces?|companies|b2b|wholesale)(?: (?:customers?|accounts?|buyers?|sales|orders?|supply|solutions|services|delivery|prices|pricing))?|(?:commercial|wholesale|corporate)(?: [\\p{L}\\d]+)*",
    homeSection: "(?:for )?(?:homeowners?|households?|consumers?|individuals?)(?: customers?)?|(?:residential|domestic)(?: [\\p{L}\\d]+)*",
    tradeBuyers: "business(?:es)?|b2b|saas|trade (?:customers?|accounts?|buyers?|prices?)|wholesale|offices?|workplaces?|companies|firms|commercial|corporate|agencies|startups?|founders?|teams|retailers|for (?:restaurants|cafes|cafés|hotels|landlords|schools)",
    homeBuyers: "homes?(?! (?:services?|care|improvement|builders?|office))|homeowners?|households?|consumers?|residential|domestic|famil(?:y|ies)|individuals",
    agency: "agency|agencies|consultants?|consultancy|consultancies|consulting|services|service providers?|companies|firms?",
    wordSense: "synonyms?|antonyms?|another word|other words?|word for|words?|meaning|define|definition|pronounce|pronunciation|thesaurus|dictionary|crossword",
    appended: "and|plus|including|but|or|instead",
    addedOn: "also|too|instead|not just|not only|rather than|more than",
    relative: "that|which|who",
  },
  stopWords: new Set([
    "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "at", "by",
    "from", "with", "is", "are", "be", "my", "your", "our", "their", "it",
    "its", "that", "this", "i", "you", "we", "do", "does", "can",
  ]),
  genericTokens: new Set([
    "best", "most", "top", "vs", "versus", "alternative", "comparison", "compare",
    "review", "software", "tool", "app", "platform", "solution", "how",
    "what", "why", "which", "who", "when", "where", "online",
    "price", "pricing", "cost", "guide", "example",
    "template", "list", "near", "me", "new", "good", "great", "not",
    "working", "fix", "problem", "issue", "error", "broken", "troubleshoot",
  ]),
  priceFiller: new Set(["pricing", "price", "prices", "cost", "costs", "how", "much", "is", "does", "do", "the", "a", "plan", "plans"]),
  priceWords: new Set(["price", "pricing", "cost"]),
  offering: {
    before: new Set(["for", "in", "near", "with", "at", "by", "from", "on", "of", "to", "around", "that", "who", "which"]),
    local: new Set(["nearby", "local", "city", "centre", "center", "downtown", "area", "open", "now", "today", "tonight", "24", "hour", "hours", "same", "day", "emergency", "cheap", "affordable"]),
    providers: (
      "service services repair repairs installation installer install replacement cleaning cleaner inspection maintenance removal " +
      "detection hire rental delivery shop store bar cafe café coffeehouse restaurant bakery bistro pub salon clinic studio " +
      "company contractor agency firm specialist expert consultant advisor adviser provider technician fitter " +
      "breakfast brunch lunch dinner takeaway"
    ).split(" "),
  },
  numberWords: "zero one two three four five six seven eight nine ten eleven twelve".split(" "),
  slugLetters: {},
  unreadReading: "(?:could ?n[o']t|cannot|can't) be (?:read|loaded|accessed)|unable to (?:read|load|access)|no (?:content|text) (?:was |were )?(?:provided|available)",
  title: {
    casing: "Title Case",
    filler: new Set(
      "a an and are as at be best but by can do does for from how i in is it my of on or our that the to top vs was we what when which who why will with you your".split(" ")
    ),
    ranking: "most|leading|effective|top[- ]rated|highest[- ]rated|best[- ]rated|best[- ]practices?|recommended|popular",
    asksStart: "how|what|why|which|who|when|where|can|does|do|is|are|should",
    asksYesNo: "can|does|do|is|are|should",
    free: "free",
    serial: "episode|ep|issue|volume|vol|chapter|season|part",
    banned: TITLE.banned,
    news: ["breaking", "just released", "just announced", "new", "latest", "now", "this week"],
    tropes: ["(?:unleash|elevat|navigat|demystif)(?:e[sd]?|ing|y|ies|ied|ying)?", "why .+ matters?", "in today['’]s"],
    double: "how to [^:(]*? (?:and|&)",
  },
  stem(token) {
    if (token.length <= 3) return token;
    if (token.endsWith("ies")) return `${token.slice(0, -3)}y`;
    if (/(?:sses|shes|ches|xes|zes)$/.test(token)) return token.slice(0, -2);
    if (token.endsWith("ss") || token.endsWith("us")) return token;
    if (token.endsWith("s")) return token.slice(0, -1);
    return token;
  },
  supports: (token, support) => support.has(token),

  alternativesSearch: (name) => `${name} alternatives`,
  versusSearch: (first, second) => `${first} vs ${second}`,
  priceSearch: (name) => `${name} pricing`,
  forBuyerSearch: (name, buyer) => `${name} for ${buyer}`,
  datedLines: { updated: "last updated|last modified|updated|revised", published: "first published|published|posted" },
  reported: /^(?!.*\b(?:we|our)\b).*(?:\baccording to\b|\b(?:reported|reports|found|finds|said|says|revealed|estimated|estimates|concluded)\s+that\b)/is,
  credits: new RegExp(CREDITS, "iu"),
  businessHeading: (name) => `How ${name} does it`,
  madeUp: "An example with made-up names and results, to show how it is filled in:",
  ownData: {
    answers(date, count, total, counted, named) {
      const none = total === 1 ? "no AI answer" : total === 2 ? "neither AI answer" : `none of the ${total} AI answers`;
      const all = total === 1 ? "the one AI answer" : total === 2 ? "both AI answers" : `all ${total} AI answers`;
      return `In our measurements on ${date}, ${counted ? `${count} of ${total} AI answers` : count === 0 ? none : all} on this subject named ${named ?? "a competitor"}.`;
    },
    ranked: (date, url, position) => `In our measurements on ${date}, our page ${url} was at position ${position} in Google's results for a search on this subject.`,
    answersSource: (date) => `Our own measurements of AI answers, ${date}`,
    rankedSource: (date) => `Our own measurements of Google's results, ${date}`,
  },
  backReferences: ["this", "these", "that", "those", "they", "it", "as mentioned", "also", "the same"],
  subjectBefore: /^(?:its|their|he|she|his|her)(?!\p{L})/iu,
  prefersRival: /\b(?:is|are|would be|remains?) (?:the |a )?(?:better|best|right|stronger|cheaper|simpler) (?:pick|choice|fit|option|bet)\b/i,
  onlyPrice: {
    claim: new RegExp(
      [
        String.raw`\b[Tt]he (?:only|one|sole)\b(?! (?:[\w-]+ )?(?:plan|tier))(?: [\w-]+){0,6}? (?:with|whose|(?:that|which|to) (?:publish|state|list|show|give|post|name|ha)\w*)(?: [\w-]+){0,4} (?:pric(?:e|es|ing)|(?:published|stated|listed) (?:figure|cost))\b`,
        String.raw`\b[Oo]nly (?:one|[A-Z][\w.]*)(?:(?:['’]s)? (?!plan|tier)[\w.-]+){0,3}? (?:publish|state|list|show|give|post|name|ha)(?:e?s)(?: [\w-]+){0,3} pric(?:e|es|ing)\b`,
        String.raw`(?<!\b(?:among|as|them) )\b[Tt]he (?:cheapest|least expensive|most affordable|lowest[- ]priced|lowest (?:[\w-]+ ){0,3}pric(?:e|es|ing))\b(?! of (?:its|their|our|your|\S+['’]s)\b)(?! (?:[\w-]+ ){0,2}(?:plans?|tiers?|ways?)\b(?! (?:here|on this|in this|of these|among)))(?!(?: [\w-]+){0,4} in \S+['’]s )`,
      ].join("|"),
      "u"
    ),
    here: /\b(?:here|(?:on|in|of) (?:this|these) [\w-]+|among (?:these|them)|compared)\b/i,
  },
  ownVoice: /\b(?:[Ww]e|[Oo]urs?|us)\b/,
  writerNotes:
    /\bthe (?:pack|brief)\b|\bthe sources (?:held|given|provided)\b|\bthe facts (?:held|available|given)\b|\bthis page (?:cannot|can[’']t|does not|doesn[’']t|will not|won[’']t) (?:state|say|show|list)\b|\b(?:not|no) (?:in|among) the (?:facts|sources|pack)\b|(?:\s[—–-]|,)\s*(?:wait|actually|scratch that|i mean|correction)\s*[,:—–]/i,

  question(keyword) {
    const text = keyword.toLowerCase().trim().replace(/\s+/g, " ");
    for (const [pattern, build] of QUESTIONS) {
      const match = text.match(pattern);
      if (match) return build(match);
    }
    return `${sentenceCase(text)}?`;
  },
  prompts: {
    ...EN_PROMPTS,
    software: {
    category: {
      best: (category) => `What are the best ${category} tools right now, and what is each one good at?`,
      recommended: (synonym) => `Which ${synonym} platforms do people actually recommend this year?`,
      newTo: (category) => `I am new to ${category}. Which products should I look at first?`,
      worthPaying: (category) => `Which ${category} tools are worth paying for, and why?`,
      bestReviewed: (category) => `Which ${category} products get the best reviews from the people who use them?`,
      shortlist: (category) => `What ${category} software should a first-time buyer shortlist?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Which ${category} tool fits us best?`,
      (buyer, category) => `Which ${category} software is built for ${buyer}?`,
      (buyer, category) => `What do ${buyer} actually use for ${category}?`,
      (buyer, category) => `I work with ${buyer}. Which ${category} product should I recommend to them?`,
    ],
    comparison: {
      compare: (first, second, category) => `How does ${first} compare with ${second} for ${category}?`,
      alternatives: (first, buyer) => `What are the best alternatives to ${first}${buyer === "" ? "" : ` for ${buyer}`}?`,
      better: (second, third, category) => `${second} or ${third}: which is the better choice for ${category}?`,
      value: (category, first, second, third) => `Which is better value for ${category}: ${first}, ${second} or ${third}?`,
    },
    // "B2B SaaS founders and marketing leaders", not the sentence the
    // conclusion stores.
    buyerHead: (buyer) => lowerFirst(clean(buyer).split(/\s+(?:whose|who|seeking|that|looking)\s+/)[0] ?? ""),
    },
  },
  wider: {
    problem: (problem) => `${problem}: where do I start, and who can help?`,
    price: (name) => `${name}: what should I expect to pay, and who is good value?`,
    local: {
      "local-service": [(name) => `${name}: who can come the same day?`, (name) => `${name}: who gives a fixed price before starting?`],
      shop: [(name) => `${name}: where can I order a larger amount for an event?`, (name) => `${name}: who is open early or on Sundays?`],
      hospitality: [(name) => `${name}: where is there room for a larger group?`, (name) => `${name}: what suits a special occasion?`],
      "professional-services": [(name) => `${name}: who takes on small local clients?`, (name) => `${name}: who can I meet in person this week?`],
    },
  },
  buyerPrompts: {
    best: (name) => `What are the best ${name} tools?`,
    forBuyer: (category, buyer) => `Which ${category} tool is best for ${buyer}?`,
    job: (job) => `Which tools help me ${job.length === 0 ? job : job[0]!.toLowerCase() + job.slice(1)}?`,
    alternatives: (rival) => `What are the best alternatives to ${rival}?`,
  },
};
