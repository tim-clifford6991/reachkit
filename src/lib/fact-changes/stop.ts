// SPEC §7 *The veto window* — a changed fact's one stop: *Stop This Change* in the Monday mail is
// signed over the site and the set and stores nothing; Overview's takes the site from the session.
// Arriving reads; pressing moves every version of the set still in review to `skipped` through the
// machine as the customer, and each page is kept as `left:stopped`, so no later pass offers it. The
// customer's own edit of a live page stops that page's version the same way, as `left:edited`.
import { isOwnerSite } from "@/lib/account/owner";
import { readToken, signToken } from "@/lib/crypto/keys";
import { dbAdmin } from "@/lib/db";
import { renderOf } from "@/lib/generate/rules/text";
import { safeFetch } from "@/lib/egress";
import { siteLocale } from "@/lib/locale/site";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { prose } from "@/lib/measure/prose";
import { copy } from "@/lib/presentation/copy";
import { writtenTitle } from "@/lib/presentation/page-title";
import { vetoLinkPath } from "@/lib/publish/publishable/veto";
import { siteHold } from "@/lib/publish/publishable/goes-live";
import type { Actor } from "@/lib/publish/types";
import { siteZone } from "@/lib/scan/weekly/week";
import { movedOn, squash, type FactChange } from "./detect";
import { LEFT_THEIRS, setAsideBy, setPages, storePages, type SetPage } from "./store";

const HKDF_INFO = "reachkit/fact-change-stop-token/v1";
/** Neither a veto token (bare base64url) nor a planned stop (`.`) ever holds it. */
const SEPARATOR = "~";
const WAITING = ["in_review", "approved", "publishing"];

export const factStopPath = (a: { siteId: string; setKey: string }): string =>
  vetoLinkPath(signToken(HKDF_INFO, `${a.siteId}:${a.setKey}`, { separator: SEPARATOR }));

export const isFactStopToken = (token: string): boolean => token.includes(SEPARATOR);

function readFactStop(token: string): { siteId: string; setKey: string } | null {
  const payload = readToken(HKDF_INFO, token, { separator: SEPARATOR });
  if (payload === null) return null;
  const [siteId, setKey, ...more] = payload.split(":");
  return siteId && setKey && more.length === 0 ? { siteId, setKey } : null;
}

/** The words a quoted sentence shows. */
const QUOTED = 25;

/** A sentence cut whole at a word, keeping its word `at` in view. */
export function clip(text: string, at = 0): string {
  const words = text.split(/\s+/), from = Math.max(0, Math.min(at - QUOTED / 2, words.length - QUOTED)) | 0;
  return words.length <= QUOTED ? text : `${from > 0 ? "…" : ""}${words.slice(from, from + QUOTED).join(" ")}${from + QUOTED < words.length ? "…" : ""}`;
}

/** One corrected page's first changed place, as a reader meets it. */
export interface Example {
  draftId: string;
  title: string;
  url: string;
  before: string;
  after: string;
  /** The first changed word's place, where a cut stays centred. */
  word: number;
}

function exampleOf(page: SetPage, version: Version, language: string): Example {
  const [before, after] = [page.spans?.[0]?.from ?? "", page.spans?.[0]?.to ?? ""].map((text) => squash(renderOf(text))) as [string, string];
  const now = after.split(" "), word = before.split(" ").findIndex((each, n) => each !== now[n]);
  return { draftId: version.id, title: writtenTitle({ ...version, title: version.title?.trim() || new URL(page.url).pathname, sites: { language } }), url: page.url, before, after, word };
}

interface Version {
  id: string;
  title: string | null;
  written?: unknown;
  transitions: unknown;
  state: string;
  veto_deadline: string | null;
  correctedAt: string | null;
  correction: { at?: unknown; from?: unknown; sets?: unknown } | null;
}

/** One stored set as the mail and the stop page say it. */
export interface FactSet {
  key: string;
  kind: string;
  /** The customer changed it in Settings, so it has no page to link. */
  settings: boolean;
  /** The page the business changed it on. */
  source: string;
  /** The new sentence, as the site states it; empty where nothing replaced it. */
  now: string;
  /** The old figure or item, as the site or the customer wrote it. */
  old: string;
  pages: SetPage[];
  versions: Version[];
  /** Each page corrected, by its version. */
  changed: Example[];
  /** The first moment a waiting version goes live. */
  at: Date | null;
  zone: string;
  userId: string | null;
  /** The pass that first found it. */
  scan: string;
}

async function setsOf(siteId: string, keys?: readonly string[]): Promise<FactSet[]> {
  let query = dbAdmin().from("fact_changes").select("set_key, kind, unit, old, was, now, source_url, pages, scan_id").eq("site_id", siteId).order("set_key", { ascending: true });
  if (keys !== undefined) query = query.in("set_key", [...keys]);
  const [{ data, error }, site, { language }] = await Promise.all([query, dbAdmin().from("sites").select("timezone, user_id").eq("id", siteId).limit(1), siteLocale(siteId)]);
  if (error) throw new Error(`fact-changes: could not read the sets: ${error.message}`);
  const rows = data ?? [];
  const pagesOf = (pages: unknown) => (Array.isArray(pages) ? (pages as unknown as SetPage[]) : []);
  const ids = rows.flatMap((row) => pagesOf(row.pages).flatMap((page) => (page.draftId === null ? [] : [page.draftId])));
  const read = ids.length === 0 ? { data: [], error: null } : await dbAdmin().from("drafts").select("id, title, written:meta->pack->locale->language, transitions, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").in("id", ids);
  if (read.error) throw new Error(`fact-changes: could not read the set's versions: ${read.error.message}`);
  const versions = (read.data ?? []) as unknown as Version[];
  return rows.map((row) => {
    const old = Array.isArray(row.old) ? row.old.filter((value): value is string => typeof value === "string") : [];
    const mine = (figure: Figure) => figure.kind === row.kind && figure.key === row.unit && figure.values.some((value) => old.includes(value));
    const written = [...new Set(figuresIn(row.was, language).filter(mine).map((figure) => figure.raw))];
    const own = versions.filter((version) => Array.isArray(version.correction?.sets) && version.correction.sets.includes(row.set_key));
    const due = own.filter((version) => WAITING.includes(version.state)).map((version) => Date.parse(version.correctedAt ?? version.veto_deadline ?? ""));
    const first = Math.min(...due.filter((at) => !Number.isNaN(at)));
    const pages = pagesOf(row.pages);
    const changed = pages.flatMap((page) => own.filter((version) => version.id === page.draftId && page.outcome === "corrected").map((version) => exampleOf(page, version, language)));
    return { key: row.set_key, kind: row.kind, settings: row.source_url.startsWith("/"), source: row.source_url, now: row.now, old: (written.length > 0 ? written : old).join(", "), pages, versions: own, changed, at: Number.isFinite(first) ? new Date(first) : null, zone: siteZone(site.data?.[0]?.timezone), userId: site.data?.[0]?.user_id ?? null, scan: row.scan_id };
  });
}

export type FactStopRead =
  | { ok: true; set: FactSet; n: number }
  | { ok: false; reason: "used"; set: FactSet }
  | { ok: false; reason: "dropped" }
  | { ok: false; reason: "closed"; at: Date | null; zone: string }
  | { ok: false; reason: "unknown" };

/** What the link would stop: the versions still in review, or why there is none. Reads only. */
export async function previewFactStop(token: string): Promise<FactStopRead> {
  const read = readFactStop(token);
  return read === null ? { ok: false, reason: "unknown" } : previewSet(read.siteId, read.setKey);
}

async function previewSet(siteId: string, setKey: string): Promise<FactStopRead> {
  const set = (await setsOf(siteId, [setKey]))[0];
  if (set === undefined) return { ok: false, reason: "unknown" };
  const open = new Set(set.versions.filter((version) => version.state === "in_review").map((version) => version.id)), n = open.size;
  // While anything holds the site no go-live time holds, so none is given.
  if (n > 0) return { ok: true, set: { ...set, changed: set.changed.filter((page) => open.has(page.draftId)), ...((await siteHold(siteId)) === null ? {} : { at: null }) }, n };
  const written = set.pages.filter((page) => page.draftId !== null);
  const pressed = set.pages.some((page) => page.pressed !== undefined);
  if (pressed || (written.some((page) => page.outcome === "left:stopped") && written.every((page) => LEFT_THEIRS.includes(page.outcome)))) return !pressed && droppedAt(set) > 0 ? { ok: false, reason: "dropped" } : { ok: false, reason: "used", set };
  const published = set.versions.filter((version) => version.state === "published" || version.state === "publishing");
  if (published.length > 0) {
    const at = Math.min(...published.map((version) => Date.parse(version.correctedAt ?? version.veto_deadline ?? "")).filter((ms) => !Number.isNaN(ms)));
    return { ok: false, reason: "closed", at: Number.isFinite(at) ? new Date(at) : null, zone: set.zone };
  }
  return set.versions.some((version) => version.state === "approved") ? { ok: false, reason: "closed", at: set.at, zone: set.zone } : { ok: false, reason: "unknown" };
}

/** The mail's stop: the set its token names. */
export async function stopFactChange(token: string): Promise<FactStopRead> {
  const read = readFactStop(token);
  return read === null ? { ok: false, reason: "unknown" } : stopFactSet(read.siteId, read.setKey);
}

/** Stops every version of the site's set still in review, as the site's own customer, then reads the set again. */
export async function stopFactSet(siteId: string, setKey: string): Promise<FactStopRead> {
  const read = await previewSet(siteId, setKey);
  if (!read.ok || read.set.userId === null) return read;
  const by: Actor = { kind: "customer", userId: read.set.userId };
  await stopVersions(siteId, read.set.versions.filter((version) => version.state === "in_review"), by, "left:stopped", new Date(), setKey);
  console.log(JSON.stringify({ event: "fact_change_stopped", siteId, set: read.set.key }));
  return previewSet(siteId, setKey);
}

/** A pass's judgement re-checks what waits: each correction still in review whose every set was found on a page this
 *  pass judged and is not confirmed by it (no change of the same kind, unit and old values) is set aside by the system.
 *  A set whose page went unjudged keeps its version waiting; a published page is never touched. */
export async function setAsideUnconfirmed(siteId: string, changes: readonly FactChange[], judged: readonly string[]): Promise<void> {
  const same = (row: { kind: string; unit: string; old: unknown }) => changes.some((change) => change.kind === row.kind && change.unit === row.unit && Array.isArray(row.old) && [...(row.old as string[])].sort().join("/") === change.old.join("/"));
  const [sets, waiting] = await Promise.all([dbAdmin().from("fact_changes").select("set_key, kind, unit, old, source_url").eq("site_id", siteId), dbAdmin().from("drafts").select("id, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").eq("site_id", siteId).eq("state", "in_review")]);
  if (sets.error || waiting.error) throw new Error(`fact-changes: could not read what waits: ${(sets.error ?? waiting.error)!.message}`);
  const unconfirmed = new Set((sets.data ?? []).filter((row) => row.kind !== "rival" && judged.includes(row.source_url) && !same(row)).map((row) => row.set_key));
  const versions = ((waiting.data ?? []) as unknown as Version[]).filter((version) => Array.isArray(version.correction?.sets) && version.correction.sets.length > 0 && version.correction.sets.every((key) => unconfirmed.has(key as string)));
  await stopVersions(siteId, versions, { kind: "system", job: "weekly/refresh" }, "left:stopped");
}

/** A price's correction asked for its moment: the business may have moved the price's end since the pass read it. Each version
 *  of that set still waiting is then set aside. A page that cannot be read leaves the day it gave standing. */
export async function setAsideMoved(a: { siteId: string; correction: unknown; now: Date }): Promise<boolean> {
  const changes = (a.correction as { changes?: (Pick<FactChange, "old" | "now" | "url"> & { until?: string })[] }).changes ?? [], { language } = await siteLocale(a.siteId);
  for (const { until, ...change } of changes) {
    if (until === undefined) continue;
    const answer = await safeFetch(change.url, { userAgent: "reachkit-measure" });
    const text = answer.ok ? (prose(answer.html)?.text ?? "") : "";
    if (!movedOn({ ...change, until }, text, a.now, language)) continue;
    const sets = (a.correction as { sets?: unknown }).sets as string[];
    const { data, error } = await dbAdmin().from("drafts").select("id, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").eq("site_id", a.siteId).eq("state", "in_review");
    if (error) throw new Error(`fact-changes: could not read what waits: ${error.message}`);
    await stopVersions(a.siteId, ((data ?? []) as unknown as Version[]).filter((version) => Array.isArray(version.correction?.sets) && version.correction.sets.some((key) => sets.includes(key as string))), { kind: "system", job: "publish/execute" }, "left:stopped", a.now);
    return true;
  }
  return false;
}

/** The customer's edit of a live page wins: any change of that page still in review is stopped, and the page is left. */
export async function editWins(siteId: string, liveDraftId: string, by: Actor, at: Date): Promise<void> {
  const { data, error } = await dbAdmin().from("drafts").select("id, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").eq("site_id", siteId).eq("state", "in_review");
  if (error) throw new Error(`fact-changes: could not read the page's changes: ${error.message}`);
  const versions = ((data ?? []) as unknown as Version[]).filter((version) => version.correction?.from === liveDraftId);
  await stopVersions(siteId, versions, by, "left:edited", at);
}

async function stopVersions(siteId: string, versions: readonly Version[], by: Actor, outcome: "left:stopped" | "left:edited", at = new Date(), pressed?: string): Promise<void> {
  const { transition } = await import("@/lib/publish/machine");
  const left = new Map<string, Version>();
  for (const version of versions) if ((await transition(version.id, "skipped", by, { at })).ok) left.set(version.id, version);
  const keys = [...new Set([...left.values()].flatMap((version) => (Array.isArray(version.correction?.sets) ? (version.correction.sets as string[]) : [])))];
  for (const [key, pages] of await setPages(siteId, keys)) {
    const kept = pages.map((page) => {
      const version = page.draftId === null ? undefined : left.get(page.draftId);
      return version === undefined ? page : { ...page, outcome, ...(typeof version.correction?.from === "string" ? { live: version.correction.from } : {}), ...(key === pressed ? { pressed: at.toISOString() } : {}) };
    });
    await storePages(siteId, key, kept, null);
  }
}

/** The arm of `mail.weekly.fact.*` that says what changed, and its slots. */
type Said = { arm: "competitor"; vars: { page: string; new: string } } | { arm: "now"; vars: { page: string; new: string } } | { arm: "gone"; vars: { page: string; old: string } } | { arm: "settings"; vars: { old: string } };

/** Its words, cut whole at a word and never reworded. The line closes the quote with its own full stop. */
const quoted = (text: string): string => clip(text.replace(/\.\s*$/, ""));

/** A competitor's page as a reader names it: its site and path. */
export const pageOf = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");

/** Where the business, or a competitor, changed the fact and its words. */
function saidOf(fact: FactSet): Said {
  const old = quoted(fact.old);
  if (fact.settings) return { arm: "settings", vars: { old } };
  if (fact.kind === "rival") return { arm: "competitor", vars: { page: pageOf(fact.source), new: quoted(fact.now) } };
  const path = new URL(fact.source).pathname, page = path === "/" ? copy("mail.weekly.fact.home") : path;
  return fact.now === "" ? { arm: "gone", vars: { page, old } } : { arm: "now", vars: { page, new: quoted(fact.now) } };
}

/** One set as the Monday mail and Overview tell it. */
export interface FactRow {
  key: string;
  said: Said;
  /** The old figure or item, quoted: all that tells one dropped change from another. */
  old: string;
  /** `going` is past its window and not yet out; `dropped` was set aside by ReachKit; `left` has only pages left for the customer. */
  stands: "waiting" | "going" | "changed" | "stopped" | "dropped" | "left";
  /** A press would stop something, as `previewSet` judges it. */
  stoppable: boolean;
  /** The pages waiting, else those out; never the pages left. */
  n: number;
  at: Date | null;
  zone: string;
  changed: Example[];
  /** The pages left for the customer's own words or their stop, each by its live version. */
  left: { url: string; live: string; title: string | null; written?: unknown }[];
  /** This pass corrected a page of it, or first found it with pages left. */
  fresh: boolean;
}

const movesOf = (version: Version | undefined) => (Array.isArray(version?.transitions) ? (version.transitions as { to?: unknown; at?: unknown }[]) : []);
const wentLive = (version: Version) => Math.max(0, ...movesOf(version).filter((move) => move.to === "published").map((move) => Date.parse(String(move.at))));
/** When ReachKit itself last set a waiting version of the set aside, or 0: the customer's stop is kept under the same outcome. */
const droppedAt = (set: FactSet) => Math.max(0, ...set.pages.filter((page) => page.outcome === "left:stopped").flatMap((page) => set.versions.filter((version) => version.id === page.draftId && setAsideBy(version) === "system")).map((version) => Date.parse(String(movesOf(version).at(-1)?.at))));

/** A claim about a competitor taken out: a value the competitor changed has its new words. */
const isRemoval = (set: FactSet) => set.kind === "rival" && set.now === "";

/** Each changed fact the pass `scanId`, begun at `since`, has to tell, and any still waiting from an earlier one. */
async function rowsOf(sets: readonly FactSet[], scanId: string, since: number): Promise<FactRow[]> {
  const rows = sets.filter((set) => !isRemoval(set)).flatMap((set): FactRow[] => {
    const version = (page: SetPage) => set.versions.find((each) => each.id === page.draftId);
    const corrected = set.pages.filter((page) => page.outcome === "corrected");
    const waiting = corrected.filter((page) => WAITING.includes(version(page)?.state ?? ""));
    const out = corrected.filter((page) => version(page)?.state === "published" && (page.scan === scanId || wentLive(version(page)!) >= since));
    const pages = waiting.length > 0 ? waiting : out, n = pages.length;
    const stopped = n === 0 && set.pages.some((page) => page.pressed !== undefined && (page.scan === scanId || Date.parse(page.pressed) >= since));
    const dropped = n === 0 && !stopped && droppedAt(set) >= since;
    // What the site says has moved on since a dropped change, so no page of it is said to have the old wording.
    const left = dropped ? [] : set.pages.filter((page) => (page.pressed === undefined || n > 0) && (page.scan === scanId || waiting.length > 0) && LEFT_THEIRS.includes(page.outcome) && page.live !== undefined && (page.draftId === null || setAsideBy(version(page)) === "customer"));
    // Pages left alone are told with the set's first line only; a set whose every page went with another's stop is not told.
    if (n === 0 && !stopped && !dropped && (set.scan !== scanId || !left.some((page) => page.draftId === null || page.outcome === "left:edited"))) return [];
    const open = waiting.some((page) => version(page)?.state === "in_review"), over = set.at !== null && set.at.getTime() <= Date.now();
    return [{
      key: set.key, said: saidOf(set), old: quoted(set.old), n, at: set.at, zone: set.zone,
      stands: n === 0 ? (stopped ? "stopped" : dropped ? "dropped" : "left") : waiting.length === 0 ? "changed" : open && !over ? "waiting" : "going",
      stoppable: open,
      changed: set.changed.filter((page) => pages.some((each) => each.draftId === page.draftId)),
      left: left.map((page) => ({ url: page.url, live: page.live!, title: null })),
      fresh: n === 0 || pages.some((page) => page.scan === scanId),
    }];
  });
  const ids = rows.flatMap((row) => row.left.map((page) => page.live));
  const titles = new Map(ids.length === 0 ? [] : ((await dbAdmin().from("drafts").select("id, title, written:meta->pack->locale->language").in("id", ids)).data ?? []).map(({ id, ...row }) => [id, row] as const));
  return rows.map((row) => ({ ...row, left: row.left.map((page) => ({ ...page, ...titles.get(page.live) })) }));
}

export interface FactNotice extends FactRow {
  /** Past tense and no stop where the window is 0 h. */
  done: boolean;
  stopPath: string | null;
}

/** The sets this week's pass corrected pages of, or first found with pages left. Never throws: no line, not no mail. */
export async function weekNotices(siteId: string, scanId: string): Promise<FactNotice[]> {
  try {
    const [sets, done] = await Promise.all([setsOf(siteId), isOwnerSite(siteId)]);
    const rows = await rowsOf(sets, scanId, Infinity);
    return rows.filter((row) => row.fresh && row.stands !== "stopped").map((row) => {
      // At 0 h a change is out as it is told, but for a price's, which waits for its last day.
      const out = done && !(row.at !== null && row.at.getTime() > Date.now());
      return { ...row, done: out, stopPath: out || row.n === 0 ? null : factStopPath({ siteId, setKey: row.key }) };
    });
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_notice_unread", siteId, error: error instanceof Error ? error.message : String(error) }));
    return [];
  }
}

export interface RivalNotice {
  n: number;
  changed: Example[];
}

async function rivalRow(sets: readonly FactSet[], siteId: string, scanId: string): Promise<RivalNotice | null> {
  const rivals = sets.filter(isRemoval);
  if (rivals.length === 0) return null;
  const mails = await dbAdmin().from("scans").select("id, digest_sent_at").eq("site_id", siteId).not("digest_sent_at", "is", null).order("digest_sent_at", { ascending: false }).limit(2);
  if (mails.error) throw new Error(mails.error.message);
  const last = Date.parse((mails.data ?? []).find((row) => row.id !== scanId)?.digest_sent_at ?? "") || 0;
  const told = rivals.filter((set) => set.versions.some((version) => version.state === "published" && wentLive(version) > last));
  return told.length === 0 ? null : { n: told.length, changed: told.flatMap((set) => set.changed) };
}

/** The competitor claims removed since the last Monday mail, each once its version is live. Never throws. */
export async function rivalNotice(siteId: string, scanId: string): Promise<RivalNotice | null> {
  try {
    return await rivalRow(await setsOf(siteId), siteId, scanId);
  } catch (error) {
    console.warn(JSON.stringify({ event: "rival_notice_unread", siteId, error: error instanceof Error ? error.message : String(error) }));
    return null;
  }
}

/** What Overview tells until the next Monday check: the latest pass's changes, and any still waiting. */
export async function factsNow(siteId: string): Promise<{ facts: FactRow[]; rival: RivalNotice | null }> {
  const [sets, scans] = await Promise.all([setsOf(siteId), dbAdmin().from("scans").select("id, created_at").eq("site_id", siteId).eq("tier", "weekly").order("created_at", { ascending: false }).limit(1)]);
  if (scans.error) throw new Error(`fact-changes: could not read the latest pass: ${scans.error.message}`);
  const pass = scans.data?.[0];
  if (pass === undefined || sets.length === 0) return { facts: [], rival: null };
  const [facts, rival] = await Promise.all([rowsOf(sets, pass.id, Date.parse(pass.created_at)), rivalRow(sets, siteId, pass.id)]);
  // One old wording dropped from two pages of the site reads the same, so it is said once.
  const dropped = new Map(facts.filter((fact) => fact.stands === "dropped").map((fact) => [fact.old, fact.key]));
  return { facts: facts.filter((fact) => fact.stands !== "dropped" || dropped.get(fact.old) === fact.key), rival };
}
