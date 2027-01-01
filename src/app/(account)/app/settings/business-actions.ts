// What a customer may do to their business profile, from Your Business and from Settings.
//
// Each is a Server Function: it reads the stored decisions, changes only the
// fields its dialog named and writes the row back, so saving one block never
// clears another.
//
// **Every one of them records what the customer has seen.** They are looking at the screen as they
// press, so everything on it has been in front of them, and only what a later pass finds is new.
// `seenNow` takes that list off the same derived reading the screen drew.
//
// **`revalidatePath` on the two screens that draw it** (a fact's, the page
// detail too), and nothing wider.
//
// SPEC §4: "Every action answers." Each returns the same three arms `SettingAnswer` already
// carries, so the panel says *saved* or *not saved* in words rather than leaving the customer to
// compare lists.
//
// **This file exports async functions and nothing else**, which is not a
// style but the rule: a `"use server"` module may export only those, and a
// constant beside them fails `next build` with "Only async functions are
// allowed to be exported in a `use server` file" — and then once per form
// that imported it. The wire names are in `./panel-state.ts` with the
// rest of the screen's, which is the reason that file exists.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import { KNOWLEDGE_BASE, OWN_FACTS } from "@/lib/config/constants";
import { saysAny } from "@/lib/generate/rules/text";
import { BUSINESS_LISTS, type BusinessEdits, type BusinessList } from "@/lib/site-profile/business/types";
import { asksSaved, offersSaved, putIn, takeOut, withinLimits, type AskChange, type OfferChange } from "@/lib/site-profile/business/change";
import { DESTINATION_HREF } from "../_shell/destinations";
import { SETTINGS_TAB_HREF } from "./tabs";
import { FOUNDER_QUESTIONS, founderAnswers } from "@/lib/site-profile/knowledge/types";
import {
  BUSINESS_FACT_FIELD,
  BUSINESS_ITEM_FIELD,
  BUSINESS_LIST_FIELD,
  BUSINESS_REMOVED_FIELD,
  type SettingAnswer,
} from "./panel-state";

const REFUSED: SettingAnswer = { answer: "refused" };

function typed(form: FormData, field: string): string {
  const value = form.get(field);
  return typeof value === "string" ? value : "";
}

/** The field a form names, or `undefined` where it named nothing in the
 *  tuple. A form that arrives with a seventh list name is refused rather
 *  than written under a key nothing reads. */
function listOf(form: FormData): BusinessList | undefined {
  const named = typed(form, BUSINESS_LIST_FIELD);
  return BUSINESS_LISTS.find((list) => list === named);
}

/**
 * Read the decisions, change them, write them back — with the derived
 * reading recorded as seen.
 *
 * The account is resolved here and not passed in: a Server Function is a
 * public entry point, and the site it writes to must come from the session
 * rather than from the form. A request with no session is sent to sign-in,
 * the same road every other `(account)` write takes.
 */
async function write(change: (stored: BusinessEdits) => BusinessEdits, answersOverview = false): Promise<SettingAnswer> {
  const { appAccountForWrite } = await import("../_session/account");
  const resolved = await appAccountForWrite();
  if (!resolved.ok) redirect(SIGNIN_PATH);
  const account = resolved.account;
  let recorded = false;

  try {
    const { readBusinessEdits, writeBusinessEdits } = await import(
      "@/lib/site-profile/business/edits"
    );
    const { seenNow } = await import("@/lib/site-profile/business/confirm");
    const { readBusinessFacts } = await import("./business-store");

    const facts = await readBusinessFacts(account);
    const stored = await readBusinessEdits(account.siteId);
    const edits = change(stored);
    if (!withinLimits(edits) && withinLimits(stored)) return REFUSED;
    await writeBusinessEdits({
      siteId: account.siteId,
      edits,
      seen: seenNow({ profile: facts.profile, market: facts.market }),
    });
    // Corrected here, so Overview does not ask again. The change is stored whatever becomes of the mark.
    if (answersOverview) await (await import("@/lib/market/infer/stored")).confirmMarket(account.siteId).catch(() => false);
    const { recordSettingsChanges } = await import("@/lib/fact-changes/settings");
    recorded = await recordSettingsChanges(account.siteId, stored, edits, facts.knowledge);
  } catch {
    return REFUSED;
  }

  // Its articles carry its name and phone, and are cached.
  if (account.homepage !== undefined) (await import("@/lib/publish/destinations/hosted/cache")).invalidateHosted({ siteId: account.siteId });
  revalidatePath(SETTINGS_TAB_HREF.market);
  revalidatePath(DESTINATION_HREF.business);
  // `now`: the next page ReachKit writes is written from what is on this
  // screen, and the screen itself already shows the change. `next-page`
  // would be a promise about a later moment, which is not what happened.
  return { answer: "saved", effect: recorded ? "facts" : "now" };
}

/**
 * Saves one list as a dialog left it: every item taken out and every one added, in one write.
 *
 * A derived item is removed by recording the decision and one the customer added by dropping it from their own
 * list, so Monday's refresh cannot bring it back. An addition clears a standing removal of the same text: a
 * customer who types it back in means to have it.
 */
export async function saveBusinessListAction(form: FormData): Promise<SettingAnswer> {
  const list = listOf(form);
  const entries = (field: string): string[] =>
    form.getAll(field).map((value) => (typeof value === "string" ? value.trim() : "")).filter((value) => value !== "");
  const removed = entries(BUSINESS_REMOVED_FIELD);
  const added = entries(BUSINESS_ITEM_FIELD);
  if (list === undefined) return REFUSED;
  return write((stored) => {
    let next = stored;
    for (const entry of removed) next = takeOut(next, list, entry);
    for (const entry of added) next = putIn(next, list, entry);
    return next;
  });
}

/** The own facts a form field may carry; `job` is the one kept in its own column. */
const FACT_FIELDS = ["name", "place", "phone", "address", "area", "hours"] as const;

/** Saves the single-text facts a form names and no other: an emptied one goes back to what the website says. */
export async function saveBusinessFactsAction(form: FormData): Promise<SettingAnswer> {
  return write((stored) => ({
    ...stored,
    ...(form.has("job") ? { job: typed(form, "job").replace(/\s+/g, " ").trim().slice(0, OWN_FACTS.JOB_CHARS) || null } : {}),
    own: { ...stored.own, ...Object.fromEntries(FACT_FIELDS.filter((field) => form.has(field)).map((field) => [field, typed(form, field)])) },
  }));
}

const Offers = z.array(z.object({ from: z.string().nullable(), to: z.string().max(OWN_FACTS.LINE_CHARS).nullable(), price: z.string().max(OWN_FACTS.LINE_CHARS).nullish() })).max(OWN_FACTS.LINES);

/** Saves the lines of what it offers that a dialog changed. */
export async function saveOffersAction(changes: readonly OfferChange[]): Promise<SettingAnswer> {
  const read = Offers.safeParse(changes);
  if (!read.success) return REFUSED;
  const lines = read.data.map(({ from, to, price }): OfferChange => ({ from, to: to?.replace(/\s+/g, " ").trim() ?? null, ...(price === undefined ? {} : { price: price?.trim() ?? null }) }));
  return write((stored) => offersSaved(stored, lines), true);
}

const Asks = z.array(z.object({ question: z.string().trim().min(1).max(KNOWLEDGE_BASE.ITEM_CHARS), answer: z.string().trim().max(KNOWLEDGE_BASE.ANSWER_CHARS).nullable() })).max(OWN_FACTS.LINES);

/** Saves the founder's answers a form names and the buyers' questions a dialog changed; every other answer stays. */
export async function saveAsksAction(form: FormData, changes: readonly AskChange[]): Promise<SettingAnswer> {
  const read = Asks.safeParse(changes);
  if (!read.success) return REFUSED;
  const given = Object.fromEntries(FOUNDER_QUESTIONS.filter((question) => form.has(question)).map((question) => [question, typed(form, question)]));
  return write((stored) => asksSaved({ ...stored, answers: founderAnswers({ ...stored.answers, ...given }) }, read.data));
}

/** The live page's detail, where the facts card is drawn. */
const PAGE_DETAIL = "/app/draft/[draftId]";

/** Switches a quotable fact off — ReachKit may no longer quote it. */
export async function switchFactOffAction(form: FormData): Promise<SettingAnswer> {
  const passage = typed(form, BUSINESS_FACT_FIELD);
  if (passage === "") return REFUSED;
  const answer = await write((stored) =>
    stored.factsOff.includes(passage)
      ? stored
      : { ...stored, factsOff: [...stored.factsOff, passage] }
  );
  revalidatePath(PAGE_DETAIL, "page");
  return answer;
}

/** Switches one back on. */
export async function switchFactOnAction(form: FormData): Promise<SettingAnswer> {
  const passage = typed(form, BUSINESS_FACT_FIELD);
  if (passage === "") return REFUSED;
  const answer = await write((stored) => ({
    ...stored,
    factsOff: stored.factsOff.filter((entry) => !saysAny(passage, new Set([entry]))),
  }));
  revalidatePath(PAGE_DETAIL, "page");
  return answer;
}
