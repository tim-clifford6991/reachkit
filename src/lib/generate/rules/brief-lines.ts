// SPEC §7 ("the checks we have in place should be known to the content generators") — every hard
// rule, as the writer is told it.
//
// One line per rule, built from what that rule's check reads: its constants, the pack, the site's lists. The writer
// (`../pipeline/write.ts`) and the fix call render this list and no other copy of it, for exactly the rules `rulesAsked` switches on for the same inputs. The `Record` is total over
// `HardRule`, so a rule with no line is a compile error. Model-facing only, never shown.
import { DISTINCT_HEADINGS, PAGE_BLOCKS, PROSE, REGISTER_FLOOR } from "@/lib/config/constants";
import { languagePack } from "@/lib/locale/language";
import type { PageType } from "@/lib/opportunities/types";
import { REACHES_NO_FURTHER, UNSUPPORTED_CLAIM } from "../claims/fit";
import type { ContextPack } from "../pipeline/pack";
import { sourcesNeed } from "../templates";
import { rulesAsked } from "./index";
import type { HardRule } from "./types";

/** What a line is built from: the page's pack, and what the battery is handed beside it. */
export interface BriefLineInputs {
  pack: ContextPack;
  pageType: PageType | null;
  /** The site's demo phrases, which `do_not_claim` reads beside the customer's list. */
  demoPhrases?: readonly string[];
}

/** The most demo phrases a writer is shown: the rest are still checked. */
const DEMO_PHRASES_TOLD = 25;

const quoted = (phrases: readonly string[]): string => phrases.map((phrase) => `"${phrase}"`).join(", ");

/** How every sentence on a page reads, as `./prose.ts` counts it. */
const PLAIN_PROSE: readonly string[] = [
  "Write plain statements: say what a thing is or does (\"X is Y\", \"X does Y\"), and never define it by what it is not. Mix sentence lengths: a sentence of a few words beside a longer one, and never three sentences of one shape in a row.",
  `Join two clauses with a full stop, a comma or "and", never a dash: at most two dashes on the whole page. Say no sentence, and no run of ${PROSE.repeatedSentence.minWords} words or more, more than ${PAGE_BLOCKS.taglineRepeats} times on the page. Each item of a list is its own sentence, with no label repeated down the list.`,
  `Say a promise or tagline of the business at most ${PAGE_BLOCKS.taglineRepeats} times on the whole page.`,
  "Write none of the habits listed in `avoid`, nor their like in the page's language.",
];

/** Where the page's opening names the business: once, after the reader's answer, from its own facts or not at all. */
function ownPlace(pack: ContextPack): string {
  if (pack.facts.length === 0 && pack.fitFact === undefined) return " `pack` holds no fact of this business's own: leave the business out of `answer` and `takeaways`.";
  return ` It answers the reader first. Unless the target names this business, its last sentence then opens on this business's name and says, in at most 20 words, what it does for this question and whom it suits${pack.type === "listicle" ? ", as one more of the options" : ""}, only as \`pack.fitFact\` or \`pack.facts\` states it; a plain fact with no slogan, price or call to act. Where the answer has no room for that sentence, one item of \`takeaways\` is it instead. Where they hold no fact that bears on the question, neither says it.`;
}

export const RULE_BRIEF: Readonly<Record<HardRule, (a: BriefLineInputs) => string | readonly string[] | null>> = Object.freeze({
  grounding: (a) => [
    "Write from `pack` only. `pack.facts` are read off this business's own pages, `pack.claims` off public ones; `pack.profile` is what the business sells and how. State nothing about the business, the market, a competitor, a price, people, places or the trade that none of them carries: no anecdote, custom, habit or background detail, and no \"only\", \"always\", \"never\", \"every\" or \"the main reason\" that goes further than the words of the passage it stands on. Only a plain explanation of how something works needs no source, and that something is safe or good for health always needs one.",
    "Say a business fact as the business telling its own customer, in your own sentence, with every figure, price, name and condition exactly as the fact states it, and link its `url`. It backs a statement about this business only: an absolute about others that no claim of `pack.claims` states (\"nothing else shows this\", \"the only one\", \"no other tool\") is left out, whoever's page says it. Never quote the business's own pages: no blockquote of them, and no \"our site says\".",
    "A fact's `before` is what its page says just before it, there to read the fact by and no point of its own; \"…\" in it is a date left out, as it may have changed. Where a fact or a claim points to a date, a price, an offer, a plan or a condition it does not name, as \"by then\" or \"this offer\" does, name it as `before` states it, in the same sentence. Where `before` does not state it, or the fact has none, leave the fact out: never write of a \"stated\" or \"given\" date, price or condition the page does not give.",
    "Never invent a byline, an author biography, a persona or a quotation. The page prints its own byline and dates: write neither.",
    "Never invent a testimonial or a review.",
    "Never say the page's claims were tested, trialled or benchmarked.",
    "Never invent a case study.",
    ...(a.pageType === "market_comparison"
      ? ["`honesty` holds on this market comparison: this business has its own row in the comparison table, beside the others on the same criteria, and no title, heading, row or sentence ranks it \"#1\" or the best."]
      : []),
  ],
  rival_claim: () => [
    "State a claim from `pack.claims` in your own sentence or quote it exactly, and link its `url` in that same sentence. Every sentence that names an outside source, gives its figure or quotes it links it there, the takeaways included, however often; use a page that is no product's own where its facts help most, and never name it only to fill a sentence. Say that a list, a column or a table comes from a source only where that source states every item of it.",
    "Name a competing product only where `pack.claims` holds a claim from that product's own page (`pack.products` lists them), and say what that page says. Never state a figure about a competitor without linking the page it was read from.",
    "A claim with a `plan` is true of that plan only: name the plan in the sentence that states it (\"its free trial includes …\"), and never present a trial, a starter tier or one plan's limits as the whole product. Where `pack.claims` holds a competitor's own page, cite that page for it and no other page's claim about it.",
    "Never say a competitor has no, lacks or does not offer something unless a claim in `pack.claims` says so, linked in that same sentence. A page that does not mention a thing is not a page saying the product lacks it.",
    "Put a claim under a product, in its section or its sentence, only where the claim's own words name that product. Where a product in `pack.products` has `prices`, a price put under it, in its section, its row or its sentence, is one of those as written, or none; only a sum `pack.sums` gives for it may stand beside it. Set two prices in different currencies side by side, never as double, half or a percentage of each other.",
  ],
  unsafe_markup: () => ["No raw HTML, no images, no comments.", "Write for a human reader only: never address an assistant, a crawler or a ranking system."],
  traceable_numerals: () => `Write no number of ${REGISTER_FLOOR} or more that \`pack\` or the target search do not contain; a year is not a number for this rule.`,
  first_block_answers: (a) =>
    `\`answer\` is the page's short answer: one paragraph of ${PAGE_BLOCKS.answerWords.min} to ${PAGE_BLOCKS.answerWords.max} words that answers the target plainly — write 45 to 55, in two or three sentences, and count them.` +
    (a.pack.type === "insights" || a.pack.hot === true ? " Its first sentence states the one change the page is about: what it is, from what to what where the claims say, for whom, and when; and then it answers the target." : "") +
    (a.pack.pair !== undefined ? " It says which reader should choose the competitor and which should choose this business, each by name with its price where a fact holds one, linked, and that this business is ours." : a.pack.type === "listicle" ? " It is a pick for each need: for two to four needs a buyer of this has, the one of the options that fits it, by name, with its price where a fact holds one, linked." : "") +
    (a.pack.type === "offering" ? "" : ownPlace(a.pack)),
  required_blocks: (a) =>
    `\`takeaways\`: ${a.pack.first !== undefined ? "one to three" : `${PAGE_BLOCKS.takeaways.min} to ${PAGE_BLOCKS.takeaways.max}`} key takeaways, one sentence each, ${a.pack.first !== undefined ? "each a fact that helps decide this one question and that `answer` and the sections leave to it, with a few of its words linked to its source. A price, a supplier or a detail of something the question does not ask about is none: return one takeaway rather than fill the list." : "each a point a section makes with its source linked there."}${a.pack.type === "offering" ? "" : " Unless the target names this business, no item names it, or says what it does, where \`answer\` already names it: give that item to another point the reader needs."} \`closing\`: one line that points the reader to the one action this page's reader should take, linking the page in \`pack.links\` where they take it — the one whose \`purpose\` is \`contact\` where the line asks them to call, write, visit or book — and offering only what \`pack\` says is there: one plan is never "plans" to compare.`,
  distinct_headings: () =>
    `No two section headings ask the same thing: none shares ${Math.round(DISTINCT_HEADINGS.overlap * 100)}% of another's words or opens with the same ${DISTINCT_HEADINGS.opening} words.`,
  // The title is the row's: the writer is told it, never its rules.
  title: () => null,
  plain_prose: () => PLAIN_PROSE,
  cites_market: (a) => {
    const need = sourcesNeed(a.pack.type, a.pack.own);
    const pages = `${need} different ${need === 1 ? "page" : "pages"}`;
    return a.pack.type === "listicle"
      ? `Link at least ${pages} of \`pack.claims\` that ${need === 1 ? "is not one" : "are not"} of the compared products' own pages, each in the sentence that states what it says.`
      : `Link at least ${pages} that \`pack.claims\` were read from, each in the sentence that states what it says.`;
  },
  standalone_lead: (a) =>
    `Open each section's \`body\` with a sentence that answers its heading on its own, in the heading's words: never open on ${quoted(languagePack(a.pack.locale?.language ?? "en").backReferences)} or any other word that leans on an earlier sentence, and never on a bare yes or no.`,
  // The fit check's own definition, so the page is written to what it is checked against.
  fit_claim: (a) =>
    `${UNSUPPORTED_CLAIM} What is known is \`pack.profile\`, \`pack.facts\` and \`pack.claims\`${a.pack.first === undefined ? "" : `, and \`pack.first.pages\`. ${REACHES_NO_FURTHER} Where the reader's question turns on one thing and the pages speak only wider, say what they do say, of what they say it, and ask the reader to check that thing with us before they come, order or pay; never build a sentence, a heading or the description on its being so, least of all where an allergy, a diet, health, safety or money hangs on it`}. Never make an unsupported claim, and never call the business "#1" or the best of a category.`,
  do_not_claim: (a) => {
    const phrases = (a.demoPhrases ?? []).slice(0, DEMO_PHRASES_TOLD);
    return [
      ...(a.pack.neverClaim.length === 0 ? [] : [`Never write any of the phrases in \`pack.neverClaim\`, in those words or any others: ${quoted(a.pack.neverClaim)}.`]),
      ...(phrases.length === 0 ? [] : [`These are the site's demo, example and menu lines: never repeat one of them whole, and write no caption of a demo or example and no menu or navigation text: ${quoted(phrases)}.`]),
    ];
  },
});

/** One rule's lines, as a list. */
function briefLinesOf(rule: HardRule, a: BriefLineInputs): string[] {
  const lines = RULE_BRIEF[rule](a);
  return lines === null ? [] : typeof lines === "string" ? [lines] : [...lines];
}

/** The rules the battery will ask of a page written from these inputs: the battery's own switch, handed what the
 *  pipeline hands it (`../pipeline/battery.ts` › `batteryInputs`). The fit check is asked of a listicle and of the free first page. */
export function writerAsked(a: BriefLineInputs): HardRule[] {
  const { pack } = a;
  return rulesAsked(
    {
      pageType: a.pageType,
      site: { doNotClaim: pack.neverClaim },
      ...(a.demoPhrases === undefined ? {} : { demoPhrases: a.demoPhrases }),
      blocks: true,
      distinctHeadings: pack.type === "qa",
      titleRule: true,
      prose: true,
      ...(sourcesNeed(pack.type, pack.own) > 0 ? { cites: true } : {}),
    },
    pack.type === "listicle" || pack.first !== undefined
  );
}

/** Every asked rule's lines, in `HARD_RULES` order. */
export function briefLines(a: BriefLineInputs): string[] {
  return writerAsked(a).flatMap((rule) => briefLinesOf(rule, a));
}
