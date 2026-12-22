// The box's one way to add or forget a test site, start a named test site's re-run or test write, start the re-score after a deploy, or clear reports after a hand edit: its own secret, the owner's daily caps, and a payload no caller composes.
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { killSwitchEngaged } from "@/jobs/kill-switch";
import { BOX_TRIGGER_CAP, BOX_TRIGGER_QUIET } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { tellOwner } from "@/lib/mail/ops/incident";
import { parseDomain } from "@/lib/scan/domain";
import { invalidateReport } from "@/lib/scan/report-cache";
import { addDays, localDay, siteZone, weekStartFor } from "@/lib/scan/weekly/week";
import { addTestSite, ForgetBody, forgetTestSite, SiteBody } from "./test-site";

const CLAIM = "box_trigger";
const OCCASION = "box-trigger";
const RAN = { rerun: "weekly_rerun", test: "draft_test" } as const;

const Body = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("rerun"), domain: z.string().min(1), early: z.literal(true).optional(), mail: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal("test"), domain: z.string().min(1), date: z.iso.date().optional() }),
  z.strictObject({ kind: z.literal("revalidate"), domains: z.array(z.string().min(1)).min(1).max(50) }),
  z.strictObject({ kind: z.literal("rescore"), sha: z.string().min(1).optional() }),
  SiteBody,
  ForgetBody,
]);
type Kind = keyof typeof RAN;

export type Send = (jobId: "weekly/refresh" | "draft/generate", events: readonly { key: string; data: Record<string, unknown> }[]) => Promise<void>;
export type Answer = { status: number; body: Record<string, unknown> };

const sha = (value: string) => createHash("sha256").update(value).digest();
const keyOf = (read: string): string => { try { return String((JSON.parse(read) as { key?: unknown }).key ?? ""); } catch { return ""; } };

function authorized(header: string | null, secret: string): boolean {
  const given = /^Bearer (.+)$/.exec(header ?? "")?.[1];
  return given !== undefined && timingSafeEqual(sha(given), sha(secret));
}

/** A flood of unauthenticated calls stores one digest row a UTC day; each is still a log line. */
async function tellUnauthenticated(now: Date): Promise<void> {
  const line = "401 unauthenticated";
  const { count, error } = await dbAdmin().from("ops_events").select("id", { count: "exact", head: true })
    .eq("kind", "owner-digest").eq("read", OCCASION).eq("code", line).gte("at", `${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (error === null && count === 0) await tellOwner(OCCASION, [line]);
}

/** Refused (unset or wrong secret, bad body, switch, window, site, cap) at 0¢ before any claim; else one claimed number, then one send. */
export async function boxTrigger(a: { authorization: string | null; secret: string | undefined; read: () => Promise<string>; now: Date; send: Send }): Promise<Answer> {
  if (a.secret === undefined) return { status: 401, body: { error: "unauthenticated" } };
  if (!authorized(a.authorization, a.secret)) {
    await tellUnauthenticated(a.now);
    return { status: 401, body: { error: "unauthenticated" } };
  }
  let body: z.infer<typeof Body> | null = null;
  try {
    body = Body.parse(JSON.parse(await a.read()));
  } catch {
    // Answered below as a bad body.
  }
  const answer: Answer = body === null ? { status: 400, body: { error: "bad_body" } } : await accepted(body, a.now, a.send).catch(() => ({ status: 503, body: { error: "unavailable" } }));
  await tellOwner(OCCASION, [`${answer.status} ${body?.kind ?? "-"}${body?.kind === "rerun" && body.mail === true ? " mail" : ""} ${String(answer.body.code ?? answer.body.error ?? (answer.status === 429 ? "cap" : "ok"))}`]);
  return answer;
}

async function accepted(body: z.infer<typeof Body>, now: Date, send: Send): Promise<Answer> {
  // Before the switch and the window: it spends and sends nothing, and a takedown must not wait an hour.
  if (body.kind === "revalidate") return revalidate(body.domains, now);
  if (body.kind === "rescore") return rescore(body.sha);
  if (killSwitchEngaged()) return { status: 423, body: { error: "kill_switch" } };
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (minute >= BOX_TRIGGER_QUIET.from && minute < BOX_TRIGGER_QUIET.until) return { status: 409, body: { error: "quiet_window" } };
  if (body.kind === "site") return addTestSite(body, now, send);
  if (body.kind === "forget") return forgetTestSite(body, now);
  const db = dbAdmin();
  const sites = await db.from("sites").select("id, domain, timezone").eq("domain", body.domain).eq("is_test", true);
  if (sites.error !== null) throw new Error(`box trigger: could not read the site: ${sites.error.message}`);
  if (sites.data.length !== 1) return { status: 409, body: { error: "not_a_test_site" } };
  const site = { id: sites.data[0]!.id, domain: body.domain, zone: siteZone(sites.data[0]!.timezone) };
  const kind: Kind = body.kind;

  const date = body.kind === "rerun" ? weekOf(site.zone, now, body.early === true) : await publishDateOf(site, now, body.date);
  const prefix = body.kind === "rerun" ? `weekly:${site.id}:${date}:rerun:` : `draft:${site.id}:${date}:test:`;
  const held = await db.from("ops_events").select("read").eq("site_id", site.id).in("kind", [RAN[kind], CLAIM]).or(`code.eq."${date}",code.like."${kind}:${date}:*"`);
  if (held.error !== null) throw new Error(`box trigger: could not read the keys: ${held.error.message}`);
  // One more than any key stored for the prefix, so a dashboard-sent key is never reused.
  const n = 1 + Math.max(0, ...held.data.map((row) => keyOf(row.read)).filter((key) => key.startsWith(prefix)).map((key) => Number(key.slice(prefix.length))).filter(Number.isInteger));
  const key = `${prefix}${n}`, code = `${kind}:${date}:${n}`;

  // The one count of the day's claims, under a lock, so concurrent calls cannot pass the cap.
  const cap = BOX_TRIGGER_CAP[kind];
  const claim = await db.rpc("box_trigger_claim", { p_site: site.id, p_code: code, p_read: JSON.stringify({ key }), p_at: now.toISOString(), p_cap: cap });
  if (claim.error !== null) return { status: 503, body: { error: "unclaimed" } };
  if (claim.data === "capped") return { status: 429, body: { kind, count: cap, cap } };
  if (claim.data !== "claimed") return { status: 409, body: { error: "retry" } };
  try {
    if (body.kind === "rerun") {
      await send("weekly/refresh", [{ key, data: { siteId: site.id, domain: site.domain, zone: site.zone, weekStart: date, at: now.toISOString(), rerun: true, ...(body.early === true ? { early: true } : {}), ...(body.mail === true ? { mail: true } : {}) } }]);
    } else {
      await send("draft/generate", [{ key, data: { siteId: site.id, publishDate: date, hour: now.toISOString(), test: true } }]);
    }
  } catch {
    return { status: 502, body: { error: "unsent", code } };
  }
  return { status: 202, body: { kind, key, code, cap } };
}

/** Starts one `scan/rescore` run. The deployer names the build it shipped, refused until that build answers, so the last build never re-scores in its place. */
async function rescore(shipped: string | undefined): Promise<Answer> {
  if (shipped !== undefined && shipped !== process.env.VERCEL_GIT_COMMIT_SHA) return { status: 409, body: { error: "not_serving" } };
  const { sendJobEvent } = await import("@/jobs/client");
  await sendJobEvent("scan/rescore", {});
  return { status: 202, body: { kind: "rescore" } };
}

/** Clears each named report and the listing after an edit made outside the app; one claimed row, no cap, no send. */
async function revalidate(asked: readonly string[], now: Date): Promise<Answer> {
  const domains = asked.flatMap((raw) => {
    const parsed = parseDomain(raw);
    return parsed.ok ? [parsed.domain] : [];
  });
  if (domains.length !== asked.length) return { status: 400, body: { error: "bad_body" } };
  const code = `revalidate:${domains.length}`;
  const claim = await dbAdmin().from("ops_events").insert({ at: now.toISOString(), kind: CLAIM, code, read: JSON.stringify({ domains }) });
  if (claim.error !== null) return { status: 503, body: { error: "unclaimed" } };
  invalidateReport(domains);
  return { status: 200, body: { kind: "revalidate", code, domains } };
}

/** The site's current local week, or next Monday's for an early pass. */
function weekOf(zone: string, now: Date, early: boolean): string {
  const week = weekStartFor({ at: now, zone });
  return early ? addDays(week, 7) : week;
}

/** The asked date within the site-local week ahead, else the earliest open planned date from tomorrow, else tomorrow. */
async function publishDateOf(site: { id: string; zone: string }, now: Date, asked: string | undefined): Promise<string> {
  const today = localDay(now, site.zone), tomorrow = addDays(today, 1);
  if (asked !== undefined && asked >= today && asked <= addDays(today, 7)) return asked;
  const planned = await dbAdmin().from("opportunities").select("planned_for").eq("site_id", site.id).eq("status", "open")
    .gte("planned_for", tomorrow).order("planned_for", { ascending: true }).limit(1);
  if (planned.error !== null) throw new Error(`box trigger: could not read the plan: ${planned.error.message}`);
  return planned.data[0]?.planned_for ?? tomorrow;
}
