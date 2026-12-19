// SPEC §7 *The veto window* — a changed fact's one stop: *Stop This Change* in the Monday mail is signed over the site and
// the set and stores nothing. Arriving reads; pressing moves every version of the set still in review to `skipped`
// through the machine (ADR-080) as the customer, and each page is kept as `left:stopped`, so no later pass offers it.
// The customer's own edit of a live page stops that page's version the same way, as `left:edited`.
import { isOwnerSite } from "@/lib/account/owner";
import { macFor, macMatches } from "@/lib/crypto/keys";
import { dbAdmin } from "@/lib/db";
import { renderOf } from "@/lib/generate/rules/text";
import { siteLocale } from "@/lib/locale/site";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { pageTitle } from "@/lib/presentation/page-title";
import { vetoLinkPath } from "@/lib/publish/publishable/veto";
import { isPublishingOn } from "@/lib/publish/switch";
import type { Actor } from "@/lib/publish/types";
import { squash, type FactChange } from "./detect";
import { setPages, storePages, type SetPage } from "./store";

const HKDF_INFO = "reachkit/fact-change-stop-token/v1";
/** Neither a veto token (bare base64url) nor a planned stop (`.`) ever holds it. */
const SEPARATOR = "~";
const WAITING = ["in_review", "approved", "publishing"];
/** The pages left because they are the customer's, as `holdOf` names them: each listed as still stating the old fact. */
const LEFT_THEIRS = ["left:edited", "left:stopped", "left:taken_down"];

export const factStopPath = (a: { siteId: string; setKey: string }): string => {
  const payload = `${a.siteId}:${a.setKey}`;
  return vetoLinkPath(`${Buffer.from(payload).toString("base64url")}${SEPARATOR}${macFor(HKDF_INFO, payload).toString("base64url")}`);
};

export const isFactStopToken = (token: string): boolean => token.includes(SEPARATOR);

function readToken(token: string): { siteId: string; setKey: string } | null {
  const [encoded, mac, ...rest] = token.split(SEPARATOR);
  if (encoded === undefined || mac === undefined || rest.length > 0) return null;
  const payload = Buffer.from(encoded, "base64url").toString("utf8");
  if (!macMatches(HKDF_INFO, payload, Buffer.from(mac, "base64url"))) return null;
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
  before: string;
  after: string;
}

function exampleOf(page: SetPage, version: Version, language: string): Example {
  const [before, after] = [page.spans?.[0]?.from ?? "", page.spans?.[0]?.to ?? ""].map((text) => squash(renderOf(text))) as [string, string];
  const now = after.split(" "), at = before.split(" ").findIndex((word, n) => word !== now[n]);
  return { draftId: version.id, title: pageTitle(version.title?.trim() || new URL(page.url).pathname, language), before: clip(before, at), after: clip(after, at) };
}

interface Version {
  id: string;
  title: string | null;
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
  let query = dbAdmin().from("fact_changes").select("set_key, kind, unit, old, was, now, source_url, pages, scan_id").eq("site_id", siteId);
  if (keys !== undefined) query = query.in("set_key", [...keys]);
  const [{ data, error }, site, { language }] = await Promise.all([query, dbAdmin().from("sites").select("timezone, user_id").eq("id", siteId).limit(1), siteLocale(siteId)]);
  if (error) throw new Error(`fact-changes: could not read the sets: ${error.message}`);
  const rows = data ?? [];
  const pagesOf = (pages: unknown) => (Array.isArray(pages) ? (pages as unknown as SetPage[]) : []);
  const ids = rows.flatMap((row) => pagesOf(row.pages).flatMap((page) => (page.draftId === null ? [] : [page.draftId])));
  const read = ids.length === 0 ? { data: [], error: null } : await dbAdmin().from("drafts").select("id, title, transitions, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").in("id", ids);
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
    return { key: row.set_key, kind: row.kind, settings: row.source_url.startsWith("/"), source: row.source_url, now: row.now, old: (written.length > 0 ? written : old).join(", "), pages, versions: own, changed, at: Number.isFinite(first) ? new Date(first) : null, zone: site.data?.[0]?.timezone ?? "UTC", userId: site.data?.[0]?.user_id ?? null, scan: row.scan_id };
  });
}

export type FactStopRead =
  | { ok: true; set: FactSet; n: number }
  | { ok: false; reason: "used"; set: FactSet }
  | { ok: false; reason: "closed"; at: Date | null; zone: string }
  | { ok: false; reason: "unknown" };

/** What the link would stop: the versions still in review, or why there is none. Reads only. */
export async function previewFactStop(token: string): Promise<FactStopRead> {
  const read = readToken(token);
  const set = read === null ? undefined : (await setsOf(read.siteId, [read.setKey]))[0];
  if (set === undefined) return { ok: false, reason: "unknown" };
  const published = set.versions.filter((version) => version.state === "published" || version.state === "publishing");
  if (published.length > 0) {
    const at = Math.min(...published.map((version) => Date.parse(version.correctedAt ?? version.veto_deadline ?? "")).filter((ms) => !Number.isNaN(ms)));
    return { ok: false, reason: "closed", at: Number.isFinite(at) ? new Date(at) : null, zone: set.zone };
  }
  const open = new Set(set.versions.filter((version) => version.state === "in_review").map((version) => version.id)), n = open.size;
  // While publishing is off no go-live time holds, so none is given.
  if (n > 0) return { ok: true, set: { ...set, changed: set.changed.filter((page) => open.has(page.draftId)), ...((await isPublishingOn(read!.siteId)) ? {} : { at: null }) }, n };
  const written = set.pages.filter((page) => page.draftId !== null);
  if (written.some((page) => page.outcome === "left:stopped") && written.every((page) => LEFT_THEIRS.includes(page.outcome))) return { ok: false, reason: "used", set };
  return set.versions.some((version) => version.state === "approved") ? { ok: false, reason: "closed", at: set.at, zone: set.zone } : { ok: false, reason: "unknown" };
}

/** Stops every version of the set still in review, as the site's own customer, then reads the set again. */
export async function stopFactChange(token: string): Promise<FactStopRead> {
  const read = await previewFactStop(token);
  if (!read.ok || read.set.userId === null) return read;
  const by: Actor = { kind: "customer", userId: read.set.userId };
  const { siteId } = readToken(token)!;
  await stopVersions(siteId, read.set.versions.filter((version) => version.state === "in_review"), by, "left:stopped");
  console.log(JSON.stringify({ event: "fact_change_stopped", siteId, set: read.set.key }));
  return previewFactStop(token);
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

/** The customer's edit of a live page wins: any change of that page still in review is stopped, and the page is left. */
export async function editWins(siteId: string, liveDraftId: string, by: Actor, at: Date): Promise<void> {
  const { data, error } = await dbAdmin().from("drafts").select("id, state, veto_deadline, correctedAt:meta->>correctedAt, correction:meta->correction").eq("site_id", siteId).eq("state", "in_review");
  if (error) throw new Error(`fact-changes: could not read the page's changes: ${error.message}`);
  const versions = ((data ?? []) as unknown as Version[]).filter((version) => version.correction?.from === liveDraftId);
  await stopVersions(siteId, versions, by, "left:edited", at);
}

async function stopVersions(siteId: string, versions: readonly Version[], by: Actor, outcome: "left:stopped" | "left:edited", at = new Date()): Promise<void> {
  const { transition } = await import("@/lib/publish/machine");
  const left = new Map<string, Version>();
  for (const version of versions) if ((await transition(version.id, "skipped", by, { at })).ok) left.set(version.id, version);
  const keys = [...new Set([...left.values()].flatMap((version) => (Array.isArray(version.correction?.sets) ? (version.correction.sets as string[]) : [])))];
  for (const [key, pages] of await setPages(siteId, keys)) {
    const kept = pages.map((page) => {
      const version = page.draftId === null ? undefined : left.get(page.draftId);
      return version === undefined ? page : { ...page, outcome, ...(typeof version.correction?.from === "string" ? { live: version.correction.from } : {}) };
    });
    await storePages(siteId, key, kept, null);
  }
}

/** One set as this week's Monday mail tells it, or `null` where it has nothing to tell this week. */
export interface FactNotice {
  settings: boolean;
  source: string;
  now: string;
  old: string;
  /** The pages this pass gave a version that is waiting or out; never the pages left. */
  n: number;
  at: Date | null;
  zone: string;
  /** Past tense and no stop where the window is 0 h. */
  done: boolean;
  stopPath: string | null;
  example: Example | null;
  /** The pages left for the customer's own words or their stop, each by its live version. */
  left: { url: string; live: string; title: string | null }[];
}

/** The sets this week's pass corrected pages of, or first found with pages left. Never throws: no line, not no mail. */
export async function weekNotices(siteId: string, scanId: string): Promise<FactNotice[]> {
  try {
    const [sets, done] = await Promise.all([setsOf(siteId), isOwnerSite(siteId)]);
    const out: FactNotice[] = [];
    for (const set of sets.filter((each) => each.kind !== "rival")) {
      const going = set.versions.filter((version) => WAITING.includes(version.state) || version.state === "published");
      const mine = set.pages.filter((page) => page.scan === scanId && page.outcome === "corrected" && going.some((version) => version.id === page.draftId)), n = mine.length;
      const left = set.pages.filter((page) => page.scan === scanId && LEFT_THEIRS.includes(page.outcome) && page.live !== undefined);
      // Pages left alone are told with the set's first line only, never again each week.
      if (n === 0 && (left.length === 0 || set.scan !== scanId)) continue;
      const titles = left.length === 0 ? [] : ((await dbAdmin().from("drafts").select("id, title").in("id", left.slice(0, 3).map((page) => page.live!))).data ?? []);
      out.push({ settings: set.settings, example: set.changed.find((page) => page.before !== "" && mine.some((each) => each.draftId === page.draftId)) ?? null, source: set.source, now: set.now, old: set.old, n, at: set.at, zone: set.zone, done, stopPath: done || n === 0 ? null : factStopPath({ siteId, setKey: set.key }), left: left.map((page) => ({ url: page.url, live: page.live!, title: titles.find((row) => row.id === page.live)?.title ?? null })) });
    }
    return out;
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_notice_unread", siteId, error: error instanceof Error ? error.message : String(error) }));
    return [];
  }
}

/** The competitor claims removed since the last Monday mail, each once its version is live. Never throws. */
export async function rivalNotice(siteId: string, scanId: string): Promise<{ n: number; example: Example | null } | null> {
  try {
    const [sets, mails] = await Promise.all([setsOf(siteId), dbAdmin().from("scans").select("id, digest_sent_at").eq("site_id", siteId).not("digest_sent_at", "is", null).order("digest_sent_at", { ascending: false }).limit(2)]);
    if (mails.error) throw new Error(mails.error.message);
    const last = Date.parse((mails.data ?? []).find((row) => row.id !== scanId)?.digest_sent_at ?? "") || 0;
    const wentLive = (version: Version) => Math.max(0, ...(Array.isArray(version.transitions) ? (version.transitions as { to?: unknown; at?: unknown }[]) : []).filter((move) => move.to === "published").map((move) => Date.parse(String(move.at))));
    const told = sets.filter((set) => set.kind === "rival" && set.versions.some((version) => version.state === "published" && wentLive(version) > last));
    return told.length === 0 ? null : { n: told.length, example: told.flatMap((set) => set.changed).find((page) => page.before !== "") ?? null };
  } catch (error) {
    console.warn(JSON.stringify({ event: "rival_notice_unread", siteId, error: error instanceof Error ? error.message : String(error) }));
    return null;
  }
}
