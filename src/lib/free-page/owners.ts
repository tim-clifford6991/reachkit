// SPEC §2 *The free first page*: the one the owner makes for a contact and sends by hand. Its link is a visit with no lead, so no mail
// can follow it; the page, its cost, its budget and its end are the free page's own.
import { after } from "next/server";
import { headers } from "next/headers";
import { isbot } from "isbot";
import { pageSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { refOf, type RefTag } from "@/lib/analytics/ref";
import { FREE_PAGE } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { failureCode, opsEvents, writeOpsEvents } from "@/lib/ops/events";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { fullDay } from "./day";
import { standingOf } from "./standing";
import type { LinkOf } from "./state";
import { changeIdle, isHeld, OWNERS, pageRowFor, TIER, visitOf, type PageRow } from "./store";
import { hasNone, want } from "./visit";
import { writePage } from "./write";

/** Longer than a run takes to start: past it, one that has not is asked for again by hand. */
const STARTS_WITHIN_MS = 120_000;

/** The day a contact's link stops working. */
const endOf = (createdAt: string): Date => new Date(Date.parse(createdAt) + FREE_PAGE.visitDays * DAY_MS);

export async function ownersLink(id: string): Promise<LinkOf | null> {
  const visit = await visitOf(id);
  return visit?.cameFrom === OWNERS ? { id, scan_id: id, domain: visit.domain, email: null, endsAt: endOf(visit.createdAt) } : null;
}

/** The run to send, `there` where the website's page needs none, or why there is none now. */
type OwnersRun = "question" | "page" | "there" | "full" | "none" | "moved";

/** Asks for the questions, or for the page once one is picked. */
export async function askOwnersPage(visitId: string, question: string | null, now: Date): Promise<OwnersRun> {
  const visit = await ownersLink(visitId);
  if (visit === null || (await hasNone(visit.domain))) return "none";
  if ((await fullDay(visit, now)) !== null) return "full";
  await want(visit.id, visit.domain, null);
  const row = await pageRowFor(visit);
  if (row === null) return "moved";
  if (row.state !== "writing" || isHeld(row, now)) return "there";
  if (question !== null && row.record.choices?.includes(question) !== true) return "moved";
  const record = { ...row.record, startedAt: now.toISOString(), ...(question === null ? {} : { picked: question }) };
  // Asked again, it is tried again.
  delete record.failure;
  delete record.notBefore;
  if (!(await changeIdle(row, record))) return "moved";
  return record.picked === undefined ? "question" : "page";
}

/** The job's body for a contact's page. */
export async function runOwnersPage(visitId: string, step: "question" | "page", now: Date): Promise<"page" | "none"> {
  const visit = await ownersLink(visitId);
  if (visit === null || (await hasNone(visit.domain))) return "none";
  const { kind } = await writePage(visit, now, step);
  return kind === "page" || (step === "question" && kind === "writing") ? "page" : "none";
}

export type OwnersState = "choose" | "working" | "stopped" | "ready" | "site_unreadable" | "other_language" | "no_question" | "failed";

function stateOf(row: PageRow | null, now: Date): OwnersState {
  if (row === null) return "stopped";
  const standing = standingOf(row);
  if (standing.kind === "page") return "ready";
  if (standing.kind === "ask") return standing.because;
  if (standing.kind === "failed") return "failed";
  if (isHeld(row, now)) return "working";
  if (row.record.choices !== undefined && row.record.picked === undefined) return "choose";
  return Date.parse(row.record.startedAt ?? "1970") > now.getTime() - STARTS_WITHIN_MS ? "working" : "stopped";
}

export interface OwnersPage {
  readonly id: string;
  readonly domain: string;
  readonly ref: RefTag | null;
  readonly endsAt: Date;
  readonly state: OwnersState;
  readonly choices: readonly string[];
  /** The question of the written page. */
  readonly question: string | null;
  readonly openedAt: Date | null;
  readonly paid: boolean;
}

/** Every page made for a contact, newest first. The website had no customer when its page was made, so one it has now paid since. */
export async function ownersPages(now: Date): Promise<OwnersPage[]> {
  const visits = await dbAdmin().from("scans").select("id, domain, ref, created_at").eq("tier", TIER).eq("came_from", OWNERS).order("created_at", { ascending: false });
  if (visits.error !== null) throw new Error(`free-page.ownersPages: ${visits.error.message}`);
  if (visits.data.length === 0) return [];
  const ids = visits.data.map((visit) => visit.id), domains = visits.data.map((visit) => visit.domain);
  const [rows, opened, byVisit, byDomain] = await Promise.all([
    Promise.all(visits.data.map(pageRowFor)),
    opsEvents("free_page_opened", { code: ids }),
    dbAdmin().from("sites").select("provisioned_from_scan_id").in("provisioned_from_scan_id", ids),
    dbAdmin().from("sites").select("domain").in("domain", domains),
  ]);
  const unread = byVisit.error ?? byDomain.error;
  if (byVisit.data === null || byDomain.data === null) throw new Error(`free-page.ownersPages: ${unread?.message ?? "no answer"}`);
  const sold = new Set([...byVisit.data.map((site) => site.provisioned_from_scan_id), ...byDomain.data.map((site) => site.domain)]);
  return visits.data.map((visit, i) => {
    const row = rows[i] ?? null, at = opened.find((event) => event.code === visit.id)?.at;
    return {
      id: visit.id,
      domain: visit.domain,
      ref: refOf(visit.ref),
      endsAt: endOf(visit.created_at),
      state: stateOf(row, now),
      choices: row?.record.choices ?? [],
      question: row?.record.page?.question ?? null,
      openedAt: at === undefined ? null : new Date(at),
      paid: sold.has(visit.id) || sold.has(visit.domain),
    };
  });
}

/** Keeps the first time the contact opened it: never the owner's own look, nor the preview a messenger draws of a link. */
export async function noteOpened(visitId: string): Promise<void> {
  if (isbot((await headers()).get("user-agent"))) return;
  const session = await pageSession();
  if (session !== null && (await isOwner(session.userId))) return;
  after(async () => {
    try {
      if ((await opsEvents("free_page_opened", { code: visitId }, { limit: 1 })).length === 0) await writeOpsEvents("free_page_opened", { code: visitId, read: new Date().toISOString().slice(0, 10) });
    } catch (error) {
      console.warn(JSON.stringify({ event: "free_page_open_uncounted", reason: failureCode(error) }));
    }
  });
}
