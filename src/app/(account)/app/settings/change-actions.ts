// BUILD §4.7 — the Server Functions behind the three answers with teeth.
//
// REQ-071's market and competitors cards change what the site is measured
// as. Every rule about what such a change *is*, and which values are
// refused, belongs to `@/lib/market/changes` and `@/lib/market/setup/rivals` and is not
// restated here. This file reads a form field, names the account, calls
// the seam, and hands back what the seam answered (`ARCHITECTURE.md`
// rule 1).
//
// **A `"use server"` module may export only async functions**, so the
// state these four hand back, the fields' wire names and the two refusal
// maps live in `./market-state`, where the panels can name them too.
//
// **One argument, and it is the form.** Not `useActionState`'s
// `(previous, form)` pair, which `../account-actions.ts` takes: the
// panel holds that answer itself so that pressing Edit again is a fresh
// question rather than a form still showing the last one. One argument is
// also the site-id guarantee stated as a signature — there is one
// parameter, it is a `FormData`, and the only names read out of it are the
// three wire names below.
//
// **Which account.** The session's, through `_session/account.ts` — never a
// value the browser sent. A Server Function is an addressable endpoint: a
// site id in the request would let any signed-in customer rewrite another
// account's answers, so no field here names one and none is read.
//
// **The rival set is read here, not sent here.** These take one typed
// domain, never the set: a set from the browser is a set a browser can
// rewrite, and `saveRivals` writes whatever it is given. The stored
// answers are read, the engine's own `addRival` / `removeRival` decides
// what the set becomes, and that is what is written — which is also the
// only way `already_present` and `set_full` can be decided against the
// truth rather than against a stale render.
//
// **A session-less press lands on `/signin`**, like every other settings
// outcome (DECISIONS 2026-09-07, #134): one rule, no exception, and no
// sentence about whether an account exists.
//
// **The engine is imported at the call, not at the top.** This module is
// imported statically by a client component — that is how a Server Function
// gets its reference — and `@/lib/market/changes` reaches `@/lib/db`, which
// parses every environment binding the moment it is evaluated. Deferring it
// keeps merely *rendering* Settings free of the database.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import type { RivalSet } from "@/lib/market/setup/rivals";
import { DESTINATION_HREF } from "../_shell/destinations";
import { VOICE_FIELD, WRITING_VOICE_FIELD } from "./voice-state";
import type { RemeasureStart } from "@/lib/scan/deep/remeasure";
import { formatDateTime } from "../_shell/format";
import { writtenLine } from "../_shell/written";
import {
  DOMAIN_REFUSAL_KEY,
  MARKET_CATEGORY_FIELD,
  MARKET_DOMAIN_FIELD,
  MARKET_LOCALE_FIELD,
  RIVAL_FIELD,
  RIVAL_REFUSAL_KEY,
  type MarketChangeState,
  type MarketRemeasureState,
} from "./market-state";

async function siteId(): Promise<string> {
  return (await site()).siteId;
}

/** The session's site, with the zone a refusal's time is written in
 *  (issue 866). Never a value the browser sent. */
async function site(): Promise<{ siteId: string; domain: string; timeZone: string | null }> {
  const { appAccountForWrite } = await import("../_session/account");
  const account = await appAccountForWrite();
  if (!account.ok) redirect(SIGNIN_PATH);
  const { siteId: id, domain, timeZone } = account.account;
  return { siteId: id, domain, timeZone };
}

/**
 * What a refused start says (issue 866).
 *
 * The same two sentences the thin-market choice is refused with
 * (`_shell/remeasure-actions.ts`): the bound is one bound and the remedy is
 * the same, so a second pair of sentences here would be the same refusal
 * worded twice. The daily one names when the founder may ask again, written
 * in the site's own zone — never the server's, and never a raw instant.
 * After a save it says so first: the change is stored, and a running check may have begun without it.
 */
function refusalLine(refused: Exclude<RemeasureStart, { started: true }>, timeZone: string | null, after: "press" | "save"): string {
  const saved = after === "save";
  if (refused.because === "running") {
    return writtenLine(saved ? "settings.market.saved.running" : "setup.remeasure.refused.running") ?? "";
  }
  return (
    writtenLine(saved ? "settings.market.saved.daily-limit" : "setup.remeasure.refused.daily-limit", {
      time: timeZone === null ? "" : formatDateTime(refused.nextAt, timeZone),
    }) ?? ""
  );
}

/** The one field each form carries, as a string. A missing or file-valued
 *  field reads as the empty string and is refused by the engine like any
 *  other value that is not a domain — never guessed at. */
function typed(form: FormData, field: string): string {
  const raw = form.get(field);
  return typeof raw === "string" ? raw : "";
}

/** A changed answer is measured at once, under the daily bound; a refused start says the change is saved and what to do next. The screen re-reads the stored answers either way. */
async function measureNow(account: { siteId: string; domain: string; timeZone: string | null }): Promise<MarketChangeState> {
  revalidatePath(DESTINATION_HREF.settings);
  const { startRemeasure } = await import("@/lib/scan/deep/remeasure");
  const started = await startRemeasure({ siteId: account.siteId, domain: account.domain });
  // The whole app re-reads on a start: the shell's panel names the pass's step.
  if (started.started) revalidatePath("/app", "layout");
  return { answer: "saved", remeasure: started.started ? { started: true } : { started: false, line: refusalLine(started, account.timeZone, "save") } };
}

/** The website the site is measured and published under. Refused where the product cannot reach it, and then nothing is written. */
export async function saveDomainAction(form: FormData): Promise<MarketChangeState> {
  const value = typed(form, MARKET_DOMAIN_FIELD);
  const { declaredAnswers, saveDomain } = await import("@/lib/market/changes");
  const account = await site();
  const result = await saveDomain({ siteId: account.siteId, domain: value });
  if (!result.ok) return { answer: "refused", lineKey: DOMAIN_REFUSAL_KEY[result.because], value };
  if (!result.changed) return { answer: "saved", note: "unchanged" };
  return measureNow({ ...account, domain: (await declaredAnswers(account.siteId)).domain });
}

/** The market, the country and the language, saved together and measured once, so the pass never starts between two of them.
 *  A pair off the list writes nothing; any word a customer uses for their market is one. */
export async function saveMarketAction(form: FormData): Promise<MarketChangeState> {
  const { localeFromKey } = await import("@/lib/locale/locales");
  const { saveCategory, saveLocale } = await import("@/lib/market/changes");
  const account = await site();
  const [category, pair] = [typed(form, MARKET_CATEGORY_FIELD), typed(form, MARKET_LOCALE_FIELD)];
  const locale = localeFromKey(pair);
  if (locale === null) return { answer: "refused", lineKey: "settings.locale.refused", value: pair };
  const moved = await saveLocale({ siteId: account.siteId, locale });
  const renamed = await saveCategory({ siteId: account.siteId, category });
  if (!moved.changed && !renamed.changed) return { answer: "saved", note: category.trim() === "" ? "cleared" : "unchanged" };
  return measureNow(account);
}

/**
 * Issue 866 — the plain way to measure again, with no answer to change
 * first.
 *
 * The same `startRemeasure` the thin-market choice presses, under the same
 * daily bound, with the same refusals and the same side-panel loader. It
 * changes no stored answer: the market is measured again as it stands, so
 * there is nothing to save and nothing to undo.
 */
export async function remeasureNowAction(): Promise<MarketRemeasureState> {
  const account = await site();
  const { startRemeasure } = await import("@/lib/scan/deep/remeasure");
  const started = await startRemeasure({ siteId: account.siteId, domain: account.domain });
  if (!started.started) return { answer: "refused", line: refusalLine(started, account.timeZone, "press") };
  revalidatePath("/app", "layout");
  revalidatePath(DESTINATION_HREF.settings);
  return { answer: "started" };
}

/**
 * SPEC.md §5 (2026-09-12) — "the same voice summary is editable in
 * settings, and the stored text is what drafting reads".
 *
 * It writes `sites.voice_text`, which is already `DraftPromptInputs`'s
 * `voiceText` — so there is one stored voice, one field, and no second
 * source of truth for a draft to disagree with. The leaf's writer stamps
 * the edit, which is what keeps a weekly refresh from overwriting it.
 *
 * **No refusal, and none is invented**: any words a customer uses for how
 * their own pages should sound are words they may use. It answers nothing
 * for the card to state beyond the revalidated read — the same posture
 * `saveMarketAction` takes towards a market nobody may refuse.
 *
 * The leaf is imported at the call, like every engine this module
 * reaches: it touches `@/lib/db`, and merely rendering Settings must not
 * need a database.
 */
export async function saveVoiceAction(form: FormData): Promise<void> {
  const { saveVoiceText } = await import("@/lib/site-profile");
  await saveVoiceText({ siteId: await siteId(), text: typed(form, VOICE_FIELD) });
  revalidatePath(DESTINATION_HREF.settings);
}

/** SPEC §7 (owner, 2026-10-10; issue 1390): the voice the customer fixes for
 *  their pages. Any value that is not one of the three hands the choice
 *  back to ReachKit. */
export async function saveWritingVoiceAction(form: FormData): Promise<void> {
  const { saveWritingVoice } = await import("@/lib/site-profile");
  const { isWritingVoice } = await import("@/lib/generate/voice/register");
  const chosen = typed(form, WRITING_VOICE_FIELD);
  await saveWritingVoice({ siteId: await siteId(), voice: isWritingVoice(chosen) ? chosen : null });
  revalidatePath(DESTINATION_HREF.settings);
}

/** The stored set, as the editing type. Every domain reads back `typed`:
 *  `sites.competitors` carries no origin, and origin is setup's fact —
 *  REQ-026 c12's suggestion-clearing on a domain change — not a settings
 *  one. A rival added here was typed here, so nothing is invented by
 *  saying so. */
function editable(rivals: readonly string[]): RivalSet {
  return rivals.map((domain) => ({ domain, origin: "typed" as const }));
}

/**
 * REQ-071 c2, c3, c4 and c8 — one rival added to the set.
 *
 * The rules are `setup/rivals.ts`'s, which REQ-071 c4 says are the same
 * rules. `addRival` decides, in its own refusal order, and this supplies
 * the three facts it asks for: the canonical form of what was typed, the
 * account's own domain to compare it against, and whether it resolves.
 *
 * The resolver runs for every value that is a domain at all, including one
 * the engine will refuse for a different reason. Asking DNS only for the
 * values that need it would mean deciding the refusal order out here — and
 * the order is deliberate and asserted in `setup/rivals.ts`, which is the
 * one place it may be decided.
 */
export async function addRivalAction(form: FormData): Promise<MarketChangeState> {
  const value = typed(form, RIVAL_FIELD);
  const site = await siteId();

  const { declaredAnswers, saveRivals } = await import("@/lib/market/changes");
  const { registrableDomain } = await import("@/lib/market/rivals/domains");
  const { addRival } = await import("@/lib/market/setup/rivals");
  const { resolvesInDns } = await import("@/lib/egress/dns");

  const answers = await declaredAnswers(site);
  const domain = registrableDomain(value);
  const added = addRival(editable(answers.rivals), {
    domain,
    origin: "typed",
    ownDomain: registrableDomain(answers.domain),
    resolves: domain === null ? false : await resolvesInDns(domain),
  });
  if (!added.ok) return { answer: "refused", lineKey: RIVAL_REFUSAL_KEY[added.because], value };

  await saveRivals({ siteId: site, rivals: added.set });
  revalidatePath(DESTINATION_HREF.settings);
  return { answer: "saved" };
}

/**
 * REQ-071 c2 and c16 — one rival taken out of the set.
 *
 * `removeRival` cannot refuse: a domain that is not in the set answers the
 * set unchanged, which is what pressing Remove twice is. **An empty set is
 * saved like any other** (c16) — the account goes on running with none,
 * and the card says no comparison will be shown until one is added.
 */
export async function removeRivalAction(form: FormData): Promise<MarketChangeState> {
  const site = await siteId();
  const { declaredAnswers, saveRivals } = await import("@/lib/market/changes");
  const { removeRival } = await import("@/lib/market/setup/rivals");

  const answers = await declaredAnswers(site);
  await saveRivals({
    siteId: site,
    rivals: removeRival(editable(answers.rivals), typed(form, RIVAL_FIELD)),
  });
  revalidatePath(DESTINATION_HREF.settings);
  return { answer: "saved" };
}
