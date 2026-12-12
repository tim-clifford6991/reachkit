// SPEC §7 (2026-10-04, D41 stages 3 and 4) — the write call and the fix call.
//
// **One call writes the page.** The writer is handed the type's template and
// the context pack, and nothing else: there is no brief, no outline, no call
// per section, no critic and no answerability pass. It returns the page in
// the template's parts — its title, short answer, takeaways, each section
// under the template's key, closing line and buyer questions — and code lays
// them out (`./compose.ts`).
//
// **One call fixes it.** A page a stage-4 check still fails after the repairs
// in code is handed back once, whole, with each check it failed and the
// sentences that failed it. There is no second fix.
//
// Every call goes through the `llm()` seam: the tier decides the model, the
// seam ledgers the spend through the cost context, and neither the prompt nor
// the response is ever logged. The ceiling is read before each call; a call
// the page cannot afford is `not_attempted`, never a rule that failed.
import { z } from "zod";
import { HEADING_GAPS, RESEARCH, RIVAL_PRICE_MAX_AGE_D, TITLE, VOICE, WRITE_AIM_MAX_WORDS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import type { Tier } from "@/lib/llm/tiers";
import { languagePack } from "@/lib/locale/language";
import { unmeasured, type Measured } from "@/lib/measure/measured";
import type { Opportunity, PageType } from "@/lib/opportunities/types";
import { briefLines } from "../rules/brief-lines";
import { HONESTY_INSTRUCTION } from "../rules/honest";
import { AVOID_LIST } from "../rules/prose-english";
import { AIM, bodyWords, type LengthRange } from "../length";
import { urlKey } from "../links/select";
import { linksOf } from "../rules/text";
import { languageRules, sectionBounds, titleFormulas, type Template } from "../templates";
import { voiceRules } from "../voice/register";
import type { ContextPack } from "./pack";
import type { FixNote } from "./repair";
import { comparisonTable } from "./table";
import { plannedTitle, titleBrief } from "./title";

/** One buyer question and its answer, as `drafts.meta.faq` holds it. */
export interface FaqEntry {
  question: string;
  answer: string;
}

const TITLES = z.array(z.string());
const TAKEAWAYS = z.array(z.string());
const SECTION = { key: z.string(), heading: z.string(), body: z.string() };
// The free page's notes say which of the lead's own pages each section was written from; the paid call is never asked.
// Capped so the extra output stays small: a longer list is cut to its first urls, never a refused page.
const FROM_MAX = 5;
const FROM = z.preprocess((value) => (Array.isArray(value) ? value.slice(0, FROM_MAX) : value), z.array(z.string()).max(FROM_MAX));
const ENTRY = { question: z.string(), answer: z.string() };
const SECTIONS = z.array(z.strictObject(SECTION));
const FAQ = z.array(z.strictObject(ENTRY));
// A list sent as text may echo a key the template showed it (a section's `block`): the key is dropped, not the page.
const READ = { sections: z.array(z.object({ ...SECTION, heading: z.string().nullable() })), faq: z.array(z.object(ENTRY)) };
const READ_FREE = z.array(z.object({ ...SECTION, heading: z.string().nullable(), from: FROM.optional() }));

type ListName = "titles" | "takeaways" | "sections" | "faq";
const isText = (list: ListName): boolean => list === "titles" || list === "takeaways";
const isObject = (value: unknown): value is object => value !== null && typeof value === "object" && !Array.isArray(value);

/** A text item sent as an object of one text field is that text. */
const oneText = (item: unknown): unknown => {
  const values = isObject(item) ? Object.values(item) : [];
  return values.length === 1 && typeof values[0] === "string" ? values[0] : item;
};

/** The list in the shape the page needs, where its content can be read: one object is a list of one. */
const shaped = (list: ListName, value: unknown): unknown =>
  isText(list) ? (Array.isArray(value) ? value.map(oneText) : value) : isObject(value) ? [value] : value;

/** A value's shape, never its text: its type, and an object's field names. */
const shapeOf = (value: unknown): string =>
  Array.isArray(value) ? `array<${[...new Set(value.map(shapeOf))].join("|")}>` : isObject(value) ? `object{${Object.keys(value).sort().join(",")}}` : value === null ? "null" : typeof value;

/** A list as the tool call returns it: a list sent as its JSON text is admitted and parsed by `partsOf`, other readable
 *  shapes are reshaped before the schema judges them, and a shape still refused is logged. */
const listOrText = <T extends z.ZodType>(list: ListName, schema: T) =>
  z.preprocess((value) => {
    const out = shaped(list, value);
    if (typeof out !== "string" && !schema.safeParse(out).success) console.warn(JSON.stringify({ event: "write_list_refused", list, shape: shapeOf(out) }));
    return out;
  }, z.union([schema, z.string()]));

const ANSWER_SCHEMA = z.strictObject({
  /** The titles the writer proposes (issue 1389): code picks one, and it is
   *  the page's `<title>` and its H1. */
  titles: listOrText("titles", TITLES),
  slug: z.string(),
  description: z.string(),
  answer: z.string(),
  takeaways: listOrText("takeaways", TAKEAWAYS),
  sections: listOrText("sections", SECTIONS),
  closing: z.string(),
  faq: listOrText("faq", FAQ),
  /** An update's note of what changed, in one sentence; empty otherwise. */
  updated: z.string(),
});
const FREE_SCHEMA = ANSWER_SCHEMA.extend({ sections: listOrText("sections", z.array(z.strictObject({ ...SECTION, from: FROM }))) });

/** What the writer returns: the page in the template's parts. */
export interface PageParts {
  titles: z.infer<typeof TITLES>;
  slug: string;
  description: string;
  answer: string;
  takeaways: z.infer<typeof TAKEAWAYS>;
  sections: (z.infer<typeof SECTIONS>[number] & { from?: string[] })[];
  closing: string;
  faq: z.infer<typeof FAQ>;
  updated: string;
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The text with raw control characters inside its string literals escaped:
 *  a long section body sometimes comes back with real newlines in it. */
function escapeControls(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    out += inString && ch < " " ? `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}` : ch;
    if (escaped) escaped = false;
    else if (inString && ch === "\\") escaped = true;
    else if (ch === '"') inString = !inString;
  }
  return out;
}

/** Each non-empty line, its list marker removed. */
const linesOf = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter((line) => line !== "");

/** The list, or why its text is not that list. A titles or takeaways list
 *  sent as plain text is one item per line. */
function listOf<T extends z.ZodType>(list: ListName, schema: T, value: unknown): { list: z.infer<T> } | { why: "json" | "schema" } {
  let got = value;
  if (typeof value === "string") {
    got = parsed(value);
    if (got === undefined) got = parsed(escapeControls(value));
    if (got === undefined && isText(list)) got = linesOf(value);
    if (got === undefined) return { why: "json" };
  }
  const read = schema.safeParse(shaped(list, got));
  return read.success ? { list: read.data } : { why: "schema" };
}

/** The answer as the page's parts, or `undeterminable` (`list_unread`) where
 *  a list that came back as text is not that list: that answer is never
 *  bought again, as the same input fails the same way. */
function partsOf(answer: Measured<z.infer<typeof ANSWER_SCHEMA | typeof FREE_SCHEMA>>, free?: boolean): Measured<PageParts> {
  if (answer.kind === "unmeasured") return answer;
  const value = answer.value;
  let unread = false;
  const read = <T extends z.ZodType>(list: ListName, schema: T): z.infer<T> => {
    const got = listOf(list, schema, value[list]);
    if ("list" in got) return got.list;
    // Which list and why, never the answer's text.
    console.warn(JSON.stringify({ event: "write_list_unread", list, why: got.why, length: String(value[list]).length }));
    unread = true;
    return [] as z.infer<T>;
  };
  // A section with no heading is left out rather than the page; the checks judge what is left.
  const sections = read("sections", free === true ? READ_FREE : READ.sections).filter((section, index): section is PageParts["sections"][number] => {
    if (section.heading !== null && section.heading.trim() !== "") return true;
    console.warn(JSON.stringify({ event: "write_section_dropped", section: `sections[${index}].heading`, was: section.heading === null ? "null" : "empty" }));
    return false;
  });
  const lists = { titles: read("titles", TITLES), takeaways: read("takeaways", TAKEAWAYS), sections, faq: read("faq", READ.faq) };
  if (unread) return unmeasured("undeterminable", answer.at, "list_unread");
  return { ...answer, value: { ...value, ...lists } };
}

/** The page as it is stored and as every check reads it. */
export interface DraftBody {
  /** The `<title>`: the search form (D51). */
  title: string;
  /** The H1: the title (issue 1389). */
  heading: string;
  slug: string;
  description: string;
  bodyMarkdown: string;
}

/** House guidance: how a page is laid out, linked and voiced. Every line that states a hard rule is that rule's own,
 *  in `../rules/brief-lines.ts`, and is told only where the battery asks it (issue 2378). */
const HOUSE_RULES = [
  "A source is cited by a Markdown link and in no other way: never a bare source name in brackets or parentheses after a sentence.",
  // Issue 1248: the market in force. It places the page; it is no fact pool.
  "Where `pack.business.market` is given, it is the market this business is in: its `category`, who buys (`buyer`) and what they hire it for (`job`). Write for that buyer and that job, and never describe the business as one of `notOurMarket`. Its `rivals` say who it competes with and are not a source. The first time the page names the business, say in the same sentence its domain (`pack.business.domain`), what it sells (`category`) and, where the market names one place it serves (`serves`), that place; never repeat them.",
  "A GFM table is a header row, a delimiter row with one `---` for every column, then one row per option.",
  "Do not write a sources list: one is added from the pages you linked.",
  "Never state a ranking position or a search volume, and never another company's scan score.",
  "A section's `body` is Markdown without its heading: paragraphs, flat lists, links, emphasis, GFM tables and one-paragraph blockquotes; a sub-point may be an H3 (###), never deeper.",
  "Each section's `heading` is the question a reader asks, in the reader's words, in sentence case, ending in a question mark. Open its `body` with a paragraph of two or three sentences, before any list or table, whose first sentence is the answer itself: the option, figure, step, place, or yes or no that `pack` supports. Where the answer differs by buyer, that sentence still gives one, for the commonest case, and the next says who should choose otherwise; it never opens on what the answer depends on.",
  "Link a page in `pack.links` once, with its url exactly as given, inside the sentence that speaks to what that page holds; link at least three of them, and no other page on the business's domain except a fact's own source.",
  "A link's text is words of the sentence that name what the reader finds at the other end — the page's `label` or a plain description of it. Never a bare number, never an address, never \"here\", \"click here\" or \"read more\", and never the page's slogan.",
  "Print no label, index or id for a fact — link text is the source's name. Write no sentence of legal, removal or refund terms.",
  "Write the title in Title Case; write headings in sentence case.",
  "Write only to the reader. Never write about `pack`, this brief, the sources or facts you were given, held or available, or what this page can or cannot state: where `pack` holds nothing on a point, say nothing of it.",
  "State one opinion of the business's own, once: its judgement on a fact of its own in `pack` (that a number is low, which step it would take first, what it would not bother with), in the paragraph that states that fact and in plain words, without labelling it an opinion. It is never a claim about what most people, businesses or sites do or get wrong: `pack` holds no such fact.",
  "Do not sum the page up at its end, and do not announce what a section is about to say: the last section ends on its last fact or instruction.",
  `Where \`pack.claims\` or \`pack.facts\` hold a statistic or a sentence worth quoting, use ${VOICE.evidence.min} to ${VOICE.evidence.max} of them on the page, each with who measured or said it and its link. Use only the ones \`pack\` holds, as it states them; where it holds fewer, use fewer, and never invent a figure, a quotation or a name.`,
  "A claim of `pack.claims` whose `timeliness` is `dated` and whose `ageAt` is more than six months before `pack.builtAt` says when in its own sentence: its month and year (\"Pew's July 2025 study\"), or its year where `ageAt` is a year. A `dated` claim with no `ageAt` is never the short answer's fact or a takeaway's.",
  "A claim of `pack.claims` whose `tier` is `review`, `vendor`, `other` or `wire` is one company's or writer's word: state it as theirs, naming who says it (\"Position Digital's roundup lists…\"), or of its own `product` or `about`; never as a general fact in a sentence that names no one, unless a claim of another tier says the same.",
];

/** A table the writer lays out itself: every cell a fact (`no_placeholder_cell` says what a cell never is). */
const WRITTEN_TABLE_RULE =
  "A comparison table names only this business and the products in `pack.products`. Every cell states what a fact says, with each price or figure linked to that fact's url inside the cell. State each price in the currency its fact states it in, and never convert one.";
/** SPEC §7 (owner, D47): the listicle's table is built in code from `pack`
 *  (`./table.ts`), and the writer writes around it. */
const BUILT_TABLE_RULE =
  "`table` is this page's comparison table, built from `pack` and placed in the at-a-glance section as it is: it is the table `honesty` and `template.blocks` ask for. Write no table anywhere on the page, and say nothing of an option that `table` or `pack` does not carry. Where an option's row leaves a criterion out, `pack` holds no fact for it: never guess the value, and never write that it is missing.";

/** What a listicle counts. Model-facing, never shown. */
const COUNTED_OPTIONS_RULE =
  "`options` are the options this page counts, this business first, and no others: write one `option` section for each, in that order, and never one for a product `options` does not hold. A number in the title or the page that counts the options is exactly how many `options` holds, and `which_to_choose` chooses among them only. Where `alternativesTo` names a product, the page lists alternatives to it: its row in `table` is marked as the one compared against, the `baseline` section says what it offers, and it is never counted, written as an `option` or chosen in the verdict. Where `alternativesTo` is null, write no `baseline` section.";

/** A listicle that counts fewer options than the pages it competes with says why, in its method section. */
const fewOptionsRule = (count: number): string =>
  `Only ${count} options qualified. In \`how_we_compared\`, say so in one plain sentence: an option is listed only where its own pricing or product page stated a fact, and only where it sells what this market buys, so the other products searchers see named were left out. Never name a product \`options\` does not hold.`;

/** A product whose price the pack does not hold is one the page says nothing about the price of. Model-facing. */
const UNPRICED_RULE =
  "`unpriced` are products named in `pack.products` whose price `pack.claims` does not hold. Say nothing about the price of any of them, in the body or in `faq`: no figure, no comparison of cost that includes them, and never how they charge or that their price is missing, unstated, unpublished or not among the facts.";

/** The researched products with no `rival_pricing` claim in the pack, by name where the market names them. */
export function unpricedProducts(pack: Pick<ContextPack, "products" | "claims" | "business">): string[] {
  const rivals = (pack.business.market as { rivals?: unknown } | null)?.rivals;
  const named = Array.isArray(rivals) ? (rivals as { name?: unknown; domain?: unknown }[]) : [];
  return pack.products
    .filter((product) => !pack.claims.some((claim) => claim.product === product.domain && claim.kind === "rival_pricing"))
    .map((product) => {
      const name = named.find((rival) => rival.domain === product.domain)?.name;
      return typeof name === "string" && name.trim() !== "" ? name.trim() : (product.name ?? product.domain);
    });
}

/** SPEC §7: a section is headed by the question buyers were seen to ask, where the pack holds one it answers. */
const ASKED_HEADINGS_RULE =
  "`pack.questions` are questions buyers were seen to ask about this topic. Where one is what a section answers, use it as that section's `heading`, in the buyer's words, tidied into a sentence; use each at most once. A section none of them fits keeps a heading in the reader's own words, and no two sections ask the same thing.";

/** A fact of the business an AI answer misstated is stated plainly on the page that owns it. Model-facing. */
const CORRECTIONS_RULE =
  "`pack.corrections` are facts about this business that AI answers state wrongly: `says` is what an answer said, `site` is what the business's own page at `url` states. State each `site` fact plainly, in one sentence of its own, with its figure or place as `site` gives it, in the section that speaks most to it. Never repeat, quote or mention what `says` said, and never say an AI answer was wrong.";

/** The site's own measurement: stated once, as measured, in the business's voice. */
const OWN_DATA_RULE =
  "`pack.ownData` is this business's own measurement. State it once, in one sentence of your own in the section it fits best, as our measurements with its date and its figures exactly as `passage` gives them. Say only what was measured: never what it proves, causes or will lead to, and never who else measured it.";

/** What a growing refresh may add. */
const GAPS_TASK =
  `\`pack.gaps\` are subtopics the pages ranked above this one cover, or searches Google already shows it for, that it does not answer. Add at most ${HEADING_GAPS.sectionsMax} new sections, each on one of them: headed by that gap's \`heading\`, worded as a reader asks it, placed where it fits among the live sections, written only from the \`pack.claims\` whose \`url\` is in that gap's \`claims\`, and linking at least one of those urls. On a gap whose heading is one of \`pack.live.queries\`, head its section with that search as the question a searcher asks. Add none on a gap those claims give nothing to say about, and say in \`updated\` which sections were added.`;

/** A comparison whose rival prices are older than D59 allows. */
const STALE_PRICES_TASK =
  `The live page states rival prices read more than ${RIVAL_PRICE_MAX_AGE_D} days ago: state each rival's price as \`pack.claims\` now give it, and drop a rival price no claim in \`pack\` states.`;

/** SPEC §6 *Where topics come from*: the competitor a question's `ai_gap` row was found winning, which research reads first. */
export function competitorOf(o: Pick<Opportunity, "evidence">): string | null {
  return o.evidence.family === "write" ? (o.evidence.win?.competitor ?? null) : null;
}

/** The winning competitor is named in the body through the pack's own claims about it, never by the writer's word. */
const COMPETITOR_RULE =
  "`competitor` is named in the answers to this question today where this business is not. Beyond the words of `pack.target.searches`, name it only in the body, and only in a sentence that states one of `pack.claims` about it (whose `product` is `competitor`) in that claim's words and links that claim's url; where such a claim says what it does well, say so. Where `pack.claims` hold nothing about it, name it nowhere else.";

export interface WriteInputs {
  template: Template;
  pack: ContextPack;
  /** How the business appears on a page of this type (issue 1136). */
  pageType: PageType | null;
  /** The words of body text the page is held to, and aims for where a target is given. */
  length: Pick<LengthRange, "floor" | "ceiling" | "each"> & { target?: number };
  /** The customer's page on the writer tier; a tier is named only by a caller with another ceiling. */
  tier?: Tier;
  /** The lead's free page (SPEC §2), whose one call is sized to fit `CAPS.FREE_C`. */
  free?: boolean;
  /** The site's demo phrases (issue 1249): the phrases `do_not_claim` reads beside the list, named to the writer (issue 2378). */
  demoPhrases?: readonly string[];
  /** The competitor this page's question was found winning (`competitorOf`). */
  competitor?: string;
  /** The last answer ran past its output cap and was cut off. */
  shorter?: true;
}

/** What the writer is told about the page's shape: the template, as data. */
function templateFor(a: WriteInputs): Record<string, unknown> {
  const { template } = a;
  // D51's formulas in the page's own language (D66).
  const words = titleFormulas(template.type, a.pack.locale?.language ?? "en");
  return {
    for: template.for,
    titles: words?.titles ?? template.titles,
    ...(template.titleNever === undefined ? {} : { titleNever: words?.titleNever ?? template.titleNever }),
    sections: template.sections,
    blocks: template.blocks,
    words: a.length,
  };
}

/** What the writer is told of the page's length: its range, its target, and each section's share of it. */
function lengthTask(a: WriteInputs): string {
  const { floor, ceiling } = a.length;
  // Asked for what one call's output holds, so the first write is never cut off, in shares of the sections the page will have.
  const target = Math.max(floor, Math.min(a.length.target ?? Math.round((floor + ceiling) / 2), a.free === true ? ceiling : WRITE_AIM_MAX_WORDS));
  const counted = a.pack.type === "update" ? "The page's sections together — the short answer and the takeaways are not counted —" : "The page's body — the short answer, the takeaways and every section together —";
  const table = tableOf(a);
  const sections = Math.max(1, a.template.sections.reduce((sum, slot) => sum + (table !== null && slot.key === "option" ? table.options.length : table !== null && slot.key === "baseline" ? Number(table.baseline !== null) : (slot.repeat?.min ?? 1)), 0));
  const each = a.length.each ?? (floor > 0 ? Math.round(target / sections) : Math.round((AIM * ceiling) / sectionBounds(a.template).max));
  const range = floor > 0 ? `between ${floor} and ${ceiling}` : `at most ${ceiling}`;
  const least = floor > 0 ? `, and no section under ${Math.ceil((floor * 1.15) / sections)}` : "";
  return `${counted} must be ${range} words, counted. Write about ${target} words — about ${each} a section${least}: a page ${floor > 0 ? `under ${floor} or ` : ""}over ${ceiling} is stopped. Give every paragraph something the reader can use — detail, an example, a comparison or a consequence drawn from \`pack\` — and never pad or restate a point to reach the length.${a.shorter === true ? ` The last answer to this ran past the room an answer has and was cut off: keep to about ${target} words, each section to its share, and stop there.` : ""}`;
}

function taskFor(a: WriteInputs): string {
  const faq = a.template.blocks.faq;
  return [
    "Write one page for `pack.target.question`, doing what `template.for` says the page is for.",
    "`template.sections` are the page's sections, in order: return each as one entry of `sections` with its `key` exactly as the template spells it, in that order — a section with `repeat` between `min` and `max` times, one after another — each under its own `heading` and doing what its `task` says.",
    plannedTitle(a.pack) !== null
      ? "`titles` is one entry: `titleRules.title`."
      : `\`titles\` is ${TITLE.candidates} different titles for the page, each one you would publish: the page's \`<title>\` and its H1 are the one of them that best holds \`titleRules\`, chosen in code. Each is the form a searcher types, follows one of \`template.titles\` and holds every rule in \`titleRules\`; make them differ in the specific they carry or in how they lead, not in a word.`,
    `\`description\` is the meta description: ${TITLE.description.min} to ${TITLE.description.max} characters, counted — write about 140 — in whole sentences, and its first sentence answers the target.`,
    lengthTask(a),
    faq === null
      ? "`faq` is empty: this page's own questions are its buyer questions."
      : faq.max === 0
      ? "`faq` is empty: no buyer question this pack can answer was asked, so the page carries none."
      : `\`faq\`: ${faq.min} to ${faq.max} questions, each one of \`pack.questions\` as the buyer asked it, tidied into a sentence, those the headings do not already ask first, and never a question about the business, its product or this site; each answer is two or three sentences and opens as a section's \`body\` does; code prints them as a section of the page.`,
    a.pack.type === "update"
      ? a.pack.live?.linkTo?.replaces !== undefined
        ? "`pack.live` is the page as it is live, its link to a page that moved already pointed in code at that page's new address (`pack.live.linkTo.url`) and named `pack.live.linkTo.title`. Return every section of it under its own heading, as it stands, that link included. Change nothing else, and say in `updated`, in one sentence, that a link now points at the page's new address."
        : a.pack.live?.linkTo !== undefined
        ? "`pack.live` is the page as it is live. Return every section of it under its own heading, as it stands. Add exactly one sentence, in the section that speaks most to it, that links `pack.live.linkTo.url` with link text naming what that newer page covers (`pack.live.linkTo.title`); the sentence states no figure and no fact that is not in `pack`. Change nothing else, and say in `updated`, in one sentence, that a link to the newer page was added."
        : [
            "`pack.live` is the page as it is live. Return every section of it under its own heading; rewrite only a section a fact in `pack` changes, and say in `updated`, in one sentence, what changed.",
            "The page stays the type it is live as (`pack.live.type`): a list of named options still names each of them.",
            // Issue 1521: the answer box moves only with the answer.
            "Return the live page's short answer (its `:::answer` box) word for word unless a fact in `pack` changes the answer to `pack.target.question`; then rewrite it to the new answer.",
            ...(a.pack.gaps === undefined ? [] : [GAPS_TASK]),
            ...(a.pack.live?.cause === "stale_prices" ? [STALE_PRICES_TASK] : []),
          ].join(" ")
      : "`updated` is empty.",
    ...(a.free === true ? [`Each section's \`from\` is the \`url\` of each \`pack.facts\` entry its body states, exactly as given, each url once and at most ${FROM_MAX}; empty where it states none.`] : []),
    "`rules` hold throughout, and `honesty` says how this business appears on the page.",
  ].join(" ");
}

const tableOf = (a: WriteInputs) => (a.template.blocks.table === undefined || a.pack.type !== "listicle" ? null : comparisonTable(a.pack, a.template.blocks.table.rivals));
function inputFor(a: WriteInputs, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const table = tableOf(a);
  const unpriced = unpricedProducts(a.pack);
  return {
    task: taskFor(a),
    template: templateFor(a),
    honesty: a.pageType === null ? null : HONESTY_INSTRUCTION[a.pageType],
    // SPEC §8 hard rule 7: the voice is the customer's own text, verbatim.
    voice: a.pack.business.voice,
    pack: a.pack,
    titleRules: titleBrief(a.pack),
    ...(table === null ? {} : { table: table.markdown, options: table.options, alternativesTo: table.baseline }),
    ...(unpriced.length === 0 ? {} : { unpriced }),
    ...(a.competitor === undefined ? {} : { competitor: a.competitor }),
    // Issue 1390: the habits stage 4 counts, so the page is asked not to
    // write what it would be stopped for.
    avoid: AVOID_LIST,
    rules: [
      ...HOUSE_RULES,
      // Issue 2378: each hard rule the battery will ask of this page, from its own line.
      ...briefLines(a),
      ...((a.pack.corrections ?? []).length === 0 ? [] : [CORRECTIONS_RULE]),
      ...(a.pack.ownData === undefined ? [] : [OWN_DATA_RULE]),
      ...(a.pack.voice === undefined ? [] : voiceRules(a.pack.voice)),
      ...(a.pack.type === "qa" || a.pack.type === "update" || a.pack.questions.length === 0 ? [] : [ASKED_HEADINGS_RULE]),
      ...(table === null ? [WRITTEN_TABLE_RULE] : [BUILT_TABLE_RULE, COUNTED_OPTIONS_RULE]),
      ...(table !== null && table.options.length < RESEARCH.optionsAim ? [fewOptionsRule(table.options.length)] : []),
      ...(unpriced.length === 0 ? [] : [UNPRICED_RULE]),
      ...(a.competitor === undefined ? [] : [COMPETITOR_RULE]),
      ...languageRules(a.pack.locale?.language ?? "en"),
    ],
    ...extra,
  };
}

/** The writer's own instructions; `pack`, the title brief built from it, the voice and the page travel apart as quoted material. */
const INSTRUCTIONS = ["task", "template", "honesty", "avoid", "rules", "locale"] as const;

/** The closing up to where the writer corrects itself (`writerNotes`): the words before carry its link; with none, it goes. */
export function closingWithoutNote(closing: string, notes: RegExp | undefined): string {
  const at = notes === undefined ? -1 : closing.search(notes);
  const kept = closing.slice(0, Math.max(at, 0)).replace(/[\s,;:—–.!?-]+$/, "");
  return at < 0 ? closing : /\]\(/.test(kept) ? `${kept}.` : "";
}

const closed = (a: WriteInputs, parts: Measured<PageParts>): Measured<PageParts> =>
  parts.kind === "unmeasured" ? parts : { ...parts, value: { ...parts.value, closing: closingWithoutNote(parts.value.closing, languagePack(a.pack.locale?.language ?? "en").writerNotes) } };

/** Stage 3: the page, in one call. */
export async function writePage(c: CostContext, a: WriteInputs): Promise<Measured<PageParts>> {
  if (c.capHit()) return unmeasured("not_attempted", new Date());
  return closed(a, partsOf(
    await llm(c, {
      site: a.free === true ? "generate.write_free" : "generate.write",
      tier: a.tier ?? "writer",
      schema: a.free === true ? FREE_SCHEMA : ANSWER_SCHEMA,
      input: inputFor(a),
      instructions: INSTRUCTIONS,
      ...(a.pack.locale === undefined ? {} : { locale: a.pack.locale }),
    }),
    a.free
  ));
}

/** Stage 4's one fix call: the page as written, each check it failed and the sentences that failed it. */
export async function fixPage(
  c: CostContext,
  a: WriteInputs & { parts: PageParts; fix: readonly FixNote[] }
): Promise<Measured<PageParts>> {
  if (c.capHit()) return unmeasured("not_attempted", new Date());
  const fixed = closed(a, partsOf(await llm(c, {
    site: "generate.fix",
    tier: a.tier ?? "writer",
    schema: ANSWER_SCHEMA,
    instructions: INSTRUCTIONS,
    ...(a.pack.locale === undefined ? {} : { locale: a.pack.locale }),
    input: inputFor(a, {
      task:
        `${taskFor(a)} \`page\` is the page as it was written, and it was stopped: \`fix\` names each check it ` +
        "failed and the sentences or the block that failed it. Return the whole page again with every one of " +
        "them put right, and change nothing else. Put each right only by mending the sentences it names, or by " +
        "adding a section that states a claim of `pack.claims` and links its url; never lengthen the page " +
        "otherwise, and where the body is over its most words, cut it back to them. A `standalone_lead` entry " +
        "names a heading whose section opens leaning on what came before: open it on a sentence that answers that heading alone.",
      page: a.parts,
      fix: a.fix,
    }),
  })));
  return fixed.kind === "measured" && padded(a.parts, fixed.value, a.pack.claims) ? unmeasured("undeterminable", fixed.at, "padded") : fixed;
}

/** A mended sentence may run about a sentence longer than the one it replaces. */
const MEND_WORDS = 25;

/** Whether the fix gained more words than its new sections that link a pack claim carry: length, not a fix. */
function padded(before: PageParts, after: PageParts, claims: readonly { url: string }[]): boolean {
  const words = (sections: PageParts["sections"]): number => sections.reduce((sum, section) => sum + bodyWords(`${section.heading}\n${section.body}`), 0);
  const had = new Set(before.sections.map((section) => section.heading.trim().toLowerCase()));
  const sourced = new Set(claims.flatMap((claim) => urlKey(claim.url) ?? []));
  const added = after.sections.filter((section) => !had.has(section.heading.trim().toLowerCase()) && linksOf(section.body).some((url) => sourced.has(urlKey(url) ?? "")));
  return words(after.sections) - words(before.sections) > words(added) + MEND_WORDS;
}
