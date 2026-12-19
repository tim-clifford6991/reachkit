// SPEC §7 *A live page changes three ways only*: an older live page gains one sentence linking a newer page. Code copies
// the live version, one small call writes the sentence, code puts it at the end of the section it names, and the version
// enters review undated, as a fact's correction does. A reply that is not that sentence writes no version.
import { z } from "zod";
import { CAPS } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { setsHeld } from "@/lib/fact-changes/store";
import { llm } from "@/lib/llm";
import type { Locale } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { opportunityById } from "@/lib/opportunities";
import { opportunityStore, readOpportunity } from "@/lib/opportunities/store";
import { linkBackOf, type Opportunity } from "@/lib/opportunities/types";
import { holdsOf } from "@/lib/publish/take-down/standing";
import type { Actor } from "@/lib/publish/types";
import { DRAFT_POLICY_VERSION } from "./cost";
import { waitingVersion } from "./edit-live";
import { linkTextProblem } from "./links/text";
import { checkStoredAt0, siteSets, stoppedBy, type RecheckWorld } from "./recheck";
import { hasLink, linksOf, renderOf, splitSentences } from "./rules/text";
import { generateStore } from "./store";

/** The most one link's call may spend, in cents. */
const LINK_CALL_C = 1;
/** The links one run adds, so a backlog never fills the run's step. */
const LINKS_A_RUN = 10;
/** The characters of a section's opening the call reads. */
const OPENING_CHARS = 240;

const BY: Actor = { kind: "system", job: "draft/generate" };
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

export interface LinkReply {
  heading: string;
  sentence: string;
}

/** Why a reply is not one sentence linking `url` once under a live heading, or `null` where it is. Pure. */
export function refusedReply(reply: LinkReply, markdown: string, url: string): "heading" | "sentence" | "link" | "figure" | null {
  const sentence = reply.sentence.trim(), links = linksOf(sentence), label = /\[([^\]]*)\]/.exec(sentence)?.[1] ?? "";
  if (!sectionsOf(markdown).some((section) => section.heading === reply.heading.trim())) return "heading";
  if (links.length !== 1 || links[0] !== url || !sentence.includes(`[${label}](${url})`) || /[<>]|!\[/.test(sentence) || linkTextProblem(label) !== null) return "link";
  if (/\n/.test(sentence) || MARKED_RE.test(sentence) || splitSentences(sentence).length !== 1 || !/[.!?]$/.test(sentence)) return "sentence";
  return /\p{N}/u.test(sentence.replace(`](${url})`, "]")) ? "figure" : null;
}

/** The live body with the sentence at the end of its section, every other byte as it was. Pure. */
export function withSentence(markdown: string, reply: LinkReply): string {
  const { end } = sectionsOf(markdown).find((section) => section.heading === reply.heading.trim())!;
  const line = markdown.slice(markdown.lastIndexOf("\n", end - 1) + 1, end);
  return `${markdown.slice(0, end)}${MARKED_RE.test(line) ? "\n\n" : " "}${reply.sentence.trim()}${markdown.slice(end)}`;
}

/** The one call. `null` where no answer came back, which leaves the link for the next run. */
export async function askSentence(cost: CostContext, a: { markdown: string; link: { url: string; title: string }; locale: Locale }): Promise<LinkReply | null> {
  const reply = await llm(cost, {
    site: "generate.link_back",
    tier: "nano",
    schema: z.strictObject({ heading: z.string(), sentence: z.string() }),
    instructions: ["task"],
    locale: a.locale,
    input: {
      task: "`page` is a live page's sections, each by its heading and how it opens. Write one sentence to stand at the end of the one section that speaks most to `newer`, pointing its reader to that newer page of the same site. `heading` is that section's heading exactly as given. `sentence` is one new sentence of at most 25 words, in the page's language, that repeats nothing the section says, with one full stop, its last character. `link` stands once inside the sentence, as part of its grammar and never after it: WORDS becomes the sentence's own words for what the newer page covers, and the rest of `link` stays as given. Say only what the newer page covers, as its title gives it, and who would want it. State no figure, no digit and nothing about what any business or product offers, and never write \"here\" or \"read more\" as the link's text.",
      page: sectionsOf(a.markdown).map(({ heading, opening }) => ({ heading, opening })),
      // A title's count or year is the figure a sentence copies from it.
      newer: { ...a.link, title: a.link.title.replace(/^\d+\s+|\s*\(\d{4}\)/g, "") },
      link: `[WORDS](${a.link.url})`,
    },
  });
  return reply.kind === "unmeasured" ? null : reply.value;
}

/** Every open link of the site's live pages, each written and entered for review, or ended with why in the log. Returns
 *  the versions that entered review. A row whose page has another version waiting is left for a later run. */
export async function addLinkBacks(a: { siteId: string; now: Date }): Promise<string[]> {
  const rows = (await opportunityStore().clusterable(a.siteId)).filter((row) => row.status === "open" || row.status === "queued").map(readOpportunity).filter((row) => linkBackOf(row) !== null);
  if (rows.length === 0) return [];
  const store = generateStore();
  const [site, report, locale, holdAt] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId), siteLocale(a.siteId), holdsOf(a.siteId)]);
  if (site === null || report === null) return [];
  const sets = await siteSets(a.siteId, site, report);
  const entered: string[] = [];
  for (const row of rows.slice(0, LINKS_A_RUN)) {
    const draftId = await addLink({ ...a, row, scanId: report.scanId, locale, holdAt, sets }).catch((error: unknown) => (log(a.siteId, row, error instanceof Error ? error.message : "error"), null));
    if (draftId !== null) entered.push(draftId);
  }
  return entered;
}

const log = (siteId: string, row: Opportunity, why: string): void => console.log(JSON.stringify({ event: "link_not_added", siteId, opportunityId: row.id, url: row.targetRef, why }));

async function addLink(a: { siteId: string; now: Date; row: Opportunity; scanId: string; locale: Locale; holdAt: Awaited<ReturnType<typeof holdsOf>>; sets: Omit<RecheckWorld, "opportunity" | "now"> }): Promise<string | null> {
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
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", holdBackCents: CAPS.DRAFT_C - LINK_CALL_C }, async (cost) => {
    const reply = await askSentence(cost, { markdown: body, link, locale: a.locale });
    if (reply === null) return (log(a.siteId, a.row, "no_answer"), null);
    const refused = refusedReply(reply, body, link.url);
    if (refused !== null) return ended(refused);
    const body_md = withSentence(body, reply), world = { ...a.sets, opportunity, now: a.now }, unjudged = { ...live.draft, rule_failures: null, hard_rule_attempts: 0 };
    const checked = await checkStoredAt0(unjudged, body_md, world);
    if (checked.kind !== "checked") return ended(checked.reason);
    // The verdict is on the battery's mended copy, so a sentence the mending cut was never judged.
    if (!(checked.patch.body_md ?? "").includes(reply.sentence.trim())) return ended("repair");
    const stops = stoppedBy(checked), before = stops.length === 0 ? null : await checkStoredAt0(unjudged, body, world);
    const added = stops.filter((rule) => before?.kind !== "checked" || !stoppedBy(before).includes(rule));
    if (added.length > 0) return ended(`rules:${added.join(",")}`);
    const links = [...(Array.isArray(meta.links) ? meta.links : []), { url: link.url, label: link.title, source: "known", why: { kind: "newer" } }];
    const draftId = await store.insertDraft({
      site_id: a.siteId, opportunity_id: a.row.id, state: "generating", title: live.draft.title, body_md, grounded_fact: live.draft.grounded_fact, attribution: live.draft.attribution, scheduled_for: null, cost_cents: cost.spentCents(),
      meta: { ...meta, links, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : live.publishedAt.toISOString(), checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { at: url, from: live.draft.id, link: link.url } },
    });
    await cost.forDraft?.(draftId);
    await store.patchDraft(draftId, { claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: true });
    const { enterReview } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now });
    if (entry.kind !== "entered") {
      log(a.siteId, a.row, entry.reason);
      await transition(draftId, "needs_attention", BY, { at: a.now, reason: `step_failed:link_${entry.reason}` });
      return null;
    }
    console.log(JSON.stringify({ event: "link_added", siteId: a.siteId, url, draftId, cents: cost.spentCents() }));
    return draftId;
  });
}
