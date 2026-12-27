// SPEC §7 *A live page changes four ways only*: a live page gains one link to another (`./link-plan`). Code copies the
// live version and links the words that already name the other page, at 0¢; where there are none, one small call writes a
// sentence in two parts, its lead and the words to link; code puts the link on those words, and the sentence at the end
// of the section it names. The version enters review undated, as a fact's correction does. A reply that is not that
// writes no version.
import { z } from "zod";
import { CAPS, LINK_BACKS_A_RUN, LINK_BACK_CALL_C, LINK_RETRY_D } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { setsHeld } from "@/lib/fact-changes/store";
import { llm } from "@/lib/llm";
import { languagePack } from "@/lib/locale/language";
import type { Language, Locale } from "@/lib/locale/locales";
import { writingLocale } from "@/lib/locale/site";
import { opportunityById } from "@/lib/opportunities";
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { persist } from "@/lib/opportunities/derive/persist";
import { addressKey, type OwnLivePage } from "@/lib/opportunities/refresh";
import { readOpportunity } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import { isOwnRefresh, linkBackOf, type Opportunity } from "@/lib/opportunities/types";
import { holdsOf } from "@/lib/publish/take-down/standing";
import type { Actor } from "@/lib/publish/types";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { DRAFT_POLICY_VERSION } from "./cost";
import { waitingVersion } from "./edit-live";
import { linkPlan, mentionOf } from "./link-plan";
import { LINK_TEXT_RULE, linkTextProblem } from "./links/text";
import { readPack } from "./pipeline/pack";
import { siteSets, versionAt0, type RecheckWorld } from "./recheck";
import { PLAIN_PROSE } from "./rules/brief-lines";
import { hasLink, linksOf, renderOf, splitSentences } from "./rules/text";
import { generateStore } from "./store";
import { languageRules } from "./templates";
import { personRule, type PageVoice } from "./voice/register";

/** The characters of a section's opening the call reads. */
const OPENING_CHARS = 240;

const BY: Actor = { kind: "system", job: "draft/links" };
const SOURCES_RE = /^(?:sources|references|quellen)$/i;
/** A line that is not prose: the sentence goes under it, never on it. */
const MARKED_RE = /^(?:\s|#|[-*+>|]|\d+[.)]\s|:::|```)/;

interface Section {
  heading: string;
  opening: string;
  /** Where its body ends, before the page's closing line. */
  end: number;
}

/** The page's own H2 sections, its sources list aside. */
export function sectionsOf(markdown: string): Section[] {
  const heads = [...markdown.matchAll(/^##[ \t]+(.+?)[ \t]*$/gm)];
  const own = heads.filter((head) => !SOURCES_RE.test(head[1]!));
  return own.map((head) => {
    const from = head.index + head[0].length, body = markdown.slice(from, heads[heads.indexOf(head) + 1]?.index).trimEnd();
    const last = body.lastIndexOf("\n\n"), line = body.slice(last).trim();
    const closes = head === own.at(-1) && body.slice(0, last).trim() !== "" && !MARKED_RE.test(line) && hasLink(line);
    return { heading: head[1]!, opening: renderOf(body.trim().split(/\n{2,}/)[0] ?? "").trim().slice(0, OPENING_CHARS), end: from + (closes ? body.slice(0, last).trimEnd() : body).length };
  });
}

interface LinkReply {
  heading: string;
  /** The sentence up to the words the link goes on, which end it. */
  lead: string;
  words: string;
}

/** `words` with a name `body` mostly capitals inside its sentences given its capitals back. Headings, tables and link
 *  labels are left out: they may capital every word. */
function namesKept(words: string, body: string): string {
  const prose = renderOf(body.replace(/^[ \t]*[#|].*$/gm, "").replace(/\[[^\]\n]*\]\([^)\s]+\)/g, "."));
  const said = [...prose.matchAll(/(?<=(?:[\p{Ll}\p{N},]|(?<!\p{L})\p{L}) )[\p{L}\p{N}]+/gu)].map((match) => match[0]);
  return words.replace(/(?<![\p{L}\p{N}'’])\p{Ll}+(?![\p{L}\p{N}])/gu, (word) => {
    const forms = said.filter((form) => form.toLowerCase() === word), named = forms.filter((form) => form !== word);
    return named.length * 2 > forms.length ? named[0]! : word;
  });
}

/** The reply's one sentence, with the link to `url` put on its words, under a live heading; or `why` it is not that. The
 *  model writes no link: a call told to write one leaves it out more often than not. `about` is the linked page's body. Pure. */
export function linkedReply(reply: LinkReply, a: { markdown: string; url: string; about: string; used: ReadonlySet<string>; language: Language }): { heading: string; sentence: string } | { why: string } {
  const heading = reply.heading.trim(), said = (text: string) => renderOf(text).replace(/\s+/g, " ").trim();
  const words = said(reply.words).replace(/[.!?,;:]+$/, ""), opened = splitSentences(said(reply.lead)).at(-1)!, problem = linkTextProblem(words);
  // A lead that already ends on the words is not made to say them twice.
  const lead = (opened.toLowerCase().endsWith(words.toLowerCase()) ? opened.slice(0, opened.length - words.length) : opened).trimEnd(), plain = `${lead} ${words}.`;
  const parts = words.split(" "), { stopWords } = languagePack(a.language);
  // Words another page links it by lose their first ones ("how to decide" is "decide"), never down to a single word.
  let from = 0;
  while (a.used.has(parts.slice(from).join(" ").toLowerCase()) || (from > 0 && stopWords.has(parts[from]?.toLowerCase() ?? ""))) from++;
  const label = parts.slice(from).join(" ");
  if (!sectionsOf(a.markdown).some((section) => section.heading === heading)) return { why: "heading" };
  if (problem !== null) return { why: `words_${problem}` };
  if (from > 0 && parts.length - from < 2) return { why: "words_used" };
  if (/[<>[\]]/.test(plain) || hasLink(plain)) return { why: "markup" };
  if (lead === "" || MARKED_RE.test(plain) || splitSentences(plain).length !== 1) return { why: "sentence" };
  if (/\p{N}/u.test(plain)) return { why: "figure" };
  return { heading, sentence: `${plain.slice(0, -label.length - 1)}[${namesKept(label, a.about)}](${a.url}).` };
}

/** The live body with the sentence at the end of its section, every other byte as it was. Pure. */
export function withSentence(markdown: string, reply: { heading: string; sentence: string }): string {
  const { end } = sectionsOf(markdown).find((section) => section.heading === reply.heading)!;
  const line = markdown.slice(markdown.lastIndexOf("\n", end - 1) + 1, end);
  return `${markdown.slice(0, end)}${MARKED_RE.test(line) ? "\n\n" : " "}${reply.sentence}${markdown.slice(end)}`;
}

/** The one call. `null` where no answer came back, which leaves the link for the next run. */
export async function askSentence(cost: CostContext, a: { markdown: string; link: { title: string }; locale: Locale; voice: PageVoice | undefined; voiceText: string | null }): Promise<LinkReply | null> {
  const reply = await llm(cost, {
    site: "generate.link_back",
    tier: "haiku",
    schema: z.strictObject({ heading: z.string(), lead: z.string(), words: z.string() }),
    locale: a.locale,
    input: {
      task: "`page` is a live page's sections, each by its heading and how it opens. Write one sentence to stand at the end of the one section that speaks most to `other`, sending its reader to that other page of the same site. `heading` is that section's heading exactly as given. The sentence is `lead`, then `words`, then a full stop that is added for you: in the page's language, and grammar a person would write when the two are read as one. It repeats nothing the section says. It reads as the page's own writer would say it: `rules` hold, `voice` is how the business sounds, and it speaks to the reader as \"you\" in the page's own form of address. `lead` is at most 15 words: the one moment its reader would want the other page, then the verb that sends them there, its last word, as in \"If the tap still drips after that, see\". It gives no other instruction and says nothing of what the other page holds or does for them. `words` is what the other page's title says, put as the end of that sentence, with nothing added from anywhere else: \"When to Call a Plumber: The Signs\" is \"when to call a plumber\", \"Is a Heat Pump Worth It?\" is \"whether a heat pump is worth it\", \"Choosing a Bakery for Your Wedding\" is \"how to choose a bakery for your wedding\", \"Gas vs Electric: How to Decide What Your Home Needs\" is \"how to decide between gas and electric\", \"Top Study Tips for Nurses\" is \"the top study tips for nurses\". The link is put on `words`, so write no address and no link yourself. State no figure, no digit and nothing about what any business or product offers.",
      rules: [...PLAIN_PROSE, LINK_TEXT_RULE, ...(a.voice === undefined ? [] : [personRule(a.voice)]), ...languageRules(a.locale.language)],
      avoid: languagePack(a.locale.language).machine.avoid,
      voice: a.voiceText,
      page: sectionsOf(a.markdown).map(({ heading, opening }) => ({ heading, opening })),
      // A title's count, its year or a closing part with a number is the figure a sentence copies from it.
      other: { title: a.link.title.replace(/^\d+\s+|\s*\(\d{4}\)|:\s[^:]*\p{N}[^:]*$/gu, "") },
    },
  });
  return reply.kind === "unmeasured" ? null : reply.value;
}

/** The day's links planned over the site's live pages, then every open one written and entered for review, or ended with
 *  why in the log. Returns the versions that entered review. A row whose page has another version waiting is left for a
 *  later run, as is one under `LINK_RETRY_D` old whose reply was not usable; a pair ended without a link rests for §6's
 *  floor. */
export async function addLinkBacks(a: { siteId: string; now: Date }): Promise<string[]> {
  const store = generateStore(), opportunities = opportunityStore();
  const [pages, locale] = await Promise.all([opportunities.refreshPages(a.siteId), writingLocale(a.siteId)]);
  // An update whose version is live is finished; a queued one would hold the page's one open place forever.
  for (const { row } of pages) if (row.status === "queued" && isOwnRefresh(row)) await opportunities.markDone(row.id);
  const held = (await opportunities.clusterable(a.siteId)).filter((row) => row.type === "refresh_page").map(readOpportunity);
  const waiting = held.filter((row) => row.status === "open" || row.status === "queued").filter((row) => !pages.some((page) => page.row.id === row.id));
  const linkOf = (row: Opportunity): string | null => (linkBackOf(row) === null ? null : addressKey(linkBackOf(row)!.url));
  const tried = held.flatMap((row) => (linkOf(row) === null || pastRefreshFloor(row.createdAt, a.now) ? [] : [`${addressKey(row.targetRef)}>${linkOf(row)}`]));
  const { created } = await persist({ candidates: linkPlan(pages, { at: a.now, language: locale.language, busy: new Map(waiting.map((row) => [addressKey(row.targetRef), linkOf(row)])), tried: new Set(tried) }) });
  const rows = [...waiting.filter((row) => linkBackOf(row) !== null), ...created];
  if (rows.length === 0) return [];
  const [site, report, holdAt] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId), holdsOf(a.siteId)]);
  if (site === null || report === null) return [];
  const sets = await siteSets(a.siteId, site, report);
  const entered: string[] = [];
  for (const row of rows.slice(0, LINK_BACKS_A_RUN)) {
    const draftId = await addLink({ ...a, row, pages, scanId: report.scanId, locale, voiceText: site.voiceText, holdAt, sets }).catch((error: unknown) => (log(a.siteId, row, error instanceof Error ? error.message : "error"), null));
    if (draftId !== null) entered.push(draftId);
  }
  return entered;
}

const log = (siteId: string, row: Opportunity, why: string): void => console.log(JSON.stringify({ event: "link_not_added", siteId, opportunityId: row.id, url: row.targetRef, why }));

async function addLink(a: { siteId: string; now: Date; row: Opportunity; pages: readonly OwnLivePage[]; scanId: string; locale: Locale; voiceText: string | null; holdAt: Awaited<ReturnType<typeof holdsOf>>; sets: Omit<RecheckWorld, "opportunity" | "now"> }): Promise<string | null> {
  const store = generateStore(), opportunities = opportunityStore(), url = a.row.targetRef, link = linkBackOf(a.row)!;
  const ended = async (why: string): Promise<null> => (log(a.siteId, a.row, why), await opportunities.markDone(a.row.id), null);
  const [live, newer] = await Promise.all([store.liveVersionAt(a.siteId, url), store.liveVersionAt(a.siteId, link.url)]);
  if (live === null || newer === null) return ended("not_live");
  const { transition } = await import("@/lib/publish/machine");
  const waiting = await waitingVersion(a.siteId, live.draft.id);
  if (waiting === "not_live") return ended("not_live");
  if (waiting !== null) {
    // A version copied from words that are no longer live would undo what replaced them: it ends, and its link is made again.
    const from = ((await store.draftById(waiting.id))?.meta as { correction?: { from?: unknown } } | null)?.correction?.from;
    if (waiting.state !== "in_review" || typeof from !== "string" || from === live.draft.id) return null;
    if (!(await transition(waiting.id, "skipped", BY, { at: a.now, reason: "live_changed" })).ok) return null;
    await opportunities.reopenIfQueued(a.row.id);
  } else if (a.row.status !== "open") return null;
  const meta = (live.draft.meta ?? {}) as Record<string, unknown>, body = live.draft.body_md ?? "";
  if (a.holdAt({ meta, transitions: live.draft.transitions, url }) !== null) return ended("held");
  if (linksOf(body).includes(link.url)) return ended("linked");
  if ((await setsHeld(a.siteId, live.draft.opportunity_id)).open) return null;
  const opportunity = await opportunityById(live.draft.opportunity_id);
  if (opportunity === null) return ended("no_topic");
  const enter = async (body_md: string, added: string, cost?: CostContext): Promise<string | null> => {
    const judged = await versionAt0(live.draft, body, body_md, { ...a.sets, opportunity, now: a.now });
    if ("reason" in judged) return ended(judged.reason);
    const { checked } = judged;
    // The verdict is on the battery's mended copy, so words the mending cut were never judged.
    if (!(checked.patch.body_md ?? "").includes(added)) return ended("repair");
    if (judged.added.length > 0) return ended(`rules:${judged.added.join(",")}`);
    const links = [...(Array.isArray(meta.links) ? meta.links : []), { url: link.url, label: link.title, source: "known", why: { kind: "newer" } }];
    const draftId = await store.insertDraft({
      site_id: a.siteId, opportunity_id: a.row.id, state: "generating", title: live.draft.title, body_md, grounded_fact: live.draft.grounded_fact, attribution: live.draft.attribution, scheduled_for: null,
      meta: { ...meta, links, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : live.publishedAt.toISOString(), checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { at: url, from: live.draft.id, link: link.url } },
    });
    await cost?.forDraft?.(draftId);
    await store.patchDraft(draftId, { claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: true });
    const { enterReview } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now, by: BY });
    if (entry.kind !== "entered") {
      log(a.siteId, a.row, entry.reason);
      await transition(draftId, "needs_attention", BY, { at: a.now, reason: `step_failed:link_${entry.reason}` });
      return null;
    }
    console.log(JSON.stringify({ event: "link_added", siteId: a.siteId, url, draftId, cents: cost?.spentCents() ?? 0 }));
    return draftId;
  };
  const { used, named } = mentionOf(a.pages, { url, publishedAt: live.publishedAt, row: a.row, markdown: body }, link.url, a.locale.language);
  if (named !== null) {
    const linked = `[${body.slice(named.from, named.to)}](${link.url})`;
    return enter(`${body.slice(0, named.from)}${linked}${body.slice(named.to)}`, linked);
  }
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", holdBackCents: CAPS.DRAFT_C - LINK_BACK_CALL_C }, async (cost) => {
    const reply = await askSentence(cost, { markdown: body, link, locale: a.locale, voice: readPack(meta)?.voice, voiceText: a.voiceText });
    if (reply === null) return (log(a.siteId, a.row, "no_answer"), null);
    const linked = linkedReply(reply, { markdown: body, url: link.url, about: newer.draft.body_md ?? "", used, language: a.locale.language });
    // Another answer to the same question is usually sound, so a young row stays open for the next day's run to ask again.
    if ("why" in linked) return a.now.getTime() - a.row.createdAt.getTime() < LINK_RETRY_D * DAY_MS ? (log(a.siteId, a.row, linked.why), null) : ended(linked.why);
    return enter(withSentence(body, linked), linked.sentence, cost);
  });
}
