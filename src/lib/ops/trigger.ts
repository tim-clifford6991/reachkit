// The box's one way to add or forget a test site, start a test write for a named test site or the owner's, say a build failed twice, start the website of a business that has none or take it one step on, open or close Website Setup to visitors, clear reports after a hand edit, or delete what one person gave the free page: its own secret, the owner's daily caps, and a payload no caller composes.
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { killSwitchEngaged } from "@/jobs/kill-switch";
import { BOX_TRIGGER_CAP, BOX_TRIGGER_QUIET } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { dbAdmin } from "@/lib/db";
import { localeOf } from "@/lib/locale/locales";
import { tellOwner } from "@/lib/mail/ops/incident";
import { parseDomain } from "@/lib/scan/domain";
import { invalidateReport } from "@/lib/scan/report-cache";
import { addDays, localDay, siteZone } from "@/lib/scan/weekly/week";
import { turnStarts } from "@/lib/site-start/switch";
import { claimBoxTrigger, opsEvents, writeOpsEvents } from "./events";
import { HomepageBody, homepageStep } from "./homepage";
import { addTestSite, boxMayRun, ForgetBody, forgetTestSite, SiteBody } from "./test-site";

const CLAIM = "box_trigger";
const OCCASION = "box-trigger";

const Body = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("test"), domain: z.string().min(1), date: z.iso.date().optional() }),
  z.strictObject({ kind: z.literal("revalidate"), domains: z.array(z.string().min(1)).min(1).max(50) }),
  z.strictObject({ kind: z.literal("build_failed"), sha: z.string().regex(/^[0-9a-f]{40}$/) }),
  z.strictObject({ kind: z.literal("forget_person"), email: z.email(), confirm: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("checkout"), email: z.email(), business: z.string().trim().min(1).max(120), country: z.string(), language: z.string(), place: z.string().trim().max(120).optional() }),
  z.strictObject({ kind: z.literal("website_setup"), open: z.boolean() }),
  SiteBody,
  ForgetBody,
  HomepageBody,
]);

export type Send = (jobId: "weekly/refresh" | "draft/generate", events: readonly { key: string; data: Record<string, unknown> }[]) => Promise<void>;
export type Answer = { status: number; body: Record<string, unknown> };

const sha = (value: string) => createHash("sha256").update(value).digest();

function authorized(header: string | null, secret: string): boolean {
  const given = /^Bearer (.+)$/.exec(header ?? "")?.[1];
  return given !== undefined && timingSafeEqual(sha(given), sha(secret));
}

/** A flood of unauthenticated calls stores one digest row a UTC day; each is still a log line. */
async function tellUnauthenticated(now: Date): Promise<void> {
  const line = "401 unauthenticated";
  const told = await opsEvents("owner-digest", { read: OCCASION, code: line, since: `${now.toISOString().slice(0, 10)}T00:00:00Z` }, { limit: 1 }).catch(() => null);
  if (told?.length === 0) await tellOwner(OCCASION, [line]);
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
  await tellOwner(OCCASION, [`${answer.status} ${body?.kind ?? "-"} ${String(answer.body.code ?? answer.body.error ?? (answer.status === 429 ? "cap" : "ok"))}`]);
  return answer;
}

async function accepted(body: z.infer<typeof Body>, now: Date, send: Send): Promise<Answer> {
  // Before the switch and the window: it spends and sends nothing, and a takedown must not wait an hour.
  if (body.kind === "revalidate") return revalidate(body.domains, now);
  // Before the switch and the window: it only adds the owner's digest line, and a held deploy must not go unsaid.
  if (body.kind === "build_failed") return (await tellOwner("production-build-failed-twice", [body.sha])) ? { status: 200, body: { kind: body.kind } } : { status: 503, body: { error: "untold" } };
  // Before the switch and the window: a person's request spends and sends nothing. Counts only, so no address reaches the digest.
  if (body.kind === "forget_person") return forgetOnRequest(body, now);
  // Before the switch and the window: it sends nothing and charges nothing, and the customer is on the call.
  if (body.kind === "checkout") return startSite(body);
  // Before the switch and the window: it spends and sends nothing, and closing must not wait an hour.
  if (body.kind === "website_setup") {
    await turnStarts(body.open);
    return { status: 200, body: { ...body } };
  }
  if (killSwitchEngaged()) return { status: 423, body: { error: "kill_switch" } };
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (minute >= BOX_TRIGGER_QUIET.from && minute < BOX_TRIGGER_QUIET.until) return { status: 409, body: { error: "quiet_window" } };
  if (body.kind === "site") return addTestSite(body, now, send);
  if (body.kind === "forget") return forgetTestSite(body, now);
  if (body.kind === "homepage") return homepageStep(body);
  const db = dbAdmin();
  const sites = await db.from("sites").select("id, domain, timezone").eq("domain", body.domain);
  if (sites.error !== null) throw new Error(`box trigger: could not read the site: ${sites.error.message}`);
  const may = await Promise.all(sites.data.map((row) => boxMayRun(row.id))), [row, second] = sites.data.filter((_, i) => may[i]);
  if (row === undefined || second !== undefined) return { status: 409, body: { error: "not_a_test_site" } };
  const site = { id: row.id, domain: body.domain, zone: siteZone(row.timezone) };

  const date = await publishDateOf(site, now, body.date);
  const prefix = `draft:${site.id}:${date}:test:`;
  const held = await Promise.all([opsEvents("draft_test", { siteId: site.id, code: date }), opsEvents(CLAIM, { siteId: site.id, codePrefix: `test:${date}:` })]);
  // One more than any key stored for the prefix, so a dashboard-sent key is never reused.
  const n = 1 + Math.max(0, ...held.flat().map(({ read }) => (read !== null && "key" in read ? String(read.key) : "")).filter((key) => key.startsWith(prefix)).map((key) => Number(key.slice(prefix.length))).filter(Number.isInteger));
  const key = `${prefix}${n}`, code = `test:${date}:${n}`;

  // The one count of the day's claims, under a lock, so concurrent calls cannot pass the cap.
  const cap = BOX_TRIGGER_CAP.test;
  const claim = await claimBoxTrigger({ siteId: site.id, code, key, at: now, cap });
  if (claim === "unclaimed") return { status: 503, body: { error: "unclaimed" } };
  if (claim === "capped") return { status: 429, body: { kind: body.kind, count: cap, cap } };
  if (claim !== "claimed") return { status: 409, body: { error: "retry" } };
  try {
    await send("draft/generate", [{ key, data: { siteId: site.id, publishDate: date, hour: now.toISOString(), test: true } }]);
  } catch {
    return { status: 502, body: { error: "unsent", code } };
  }
  return { status: 202, body: { kind: body.kind, key, code, cap } };
}

/** Counts what one person gave the free page; deletes it only with `confirm`, and not while a checkout may still become an account. An account's own goes with the account. */
async function forgetOnRequest(body: { email: string; confirm?: boolean | undefined }, now: Date): Promise<Answer> {
  const confirm = body.confirm === true;
  const found = await (await import("@/lib/free-page/forget")).forgetPerson({ email: body.email, confirm, now });
  const refused = confirm && found.checkoutUntil !== null;
  return { status: refused ? 409 : 200, body: { kind: "forget_person", ...(refused ? { error: "checkout_open" } : {}), ...found } };
}

/** The link of a website we start for a business on a call: they choose the name and pay on the same screens as anyone. */
async function startSite(body: { kind: "checkout"; email: string; business: string; country: string; language: string; place?: string | undefined }): Promise<Answer> {
  const locale = localeOf(body.country, body.language);
  if (locale === null) return { status: 400, body: { error: "bad_body" } };
  const { openStart, siteRefusal, startPath } = await import("@/lib/site-start");
  const error = await siteRefusal(body.email);
  if (error !== null) return { status: error === "unavailable" ? 503 : 409, body: { kind: body.kind, error } };
  const id = await openStart({ email: body.email, business: body.business, locale, place: body.place ?? null, ours: true });
  return { status: 200, body: { kind: body.kind, url: new URL(startPath(id), env.NEXT_PUBLIC_APP_URL).toString() } };
}

/** Clears each named report and the listing after an edit made outside the app; one claimed row, no cap, no send. */
async function revalidate(asked: readonly string[], now: Date): Promise<Answer> {
  const domains = asked.flatMap((raw) => {
    const parsed = parseDomain(raw);
    return parsed.ok ? [parsed.domain] : [];
  });
  if (domains.length !== asked.length) return { status: 400, body: { error: "bad_body" } };
  const code = `revalidate:${domains.length}`;
  try {
    await writeOpsEvents(CLAIM, { at: now.toISOString(), code, read: { domains } });
  } catch {
    return { status: 503, body: { error: "unclaimed" } };
  }
  invalidateReport(domains);
  return { status: 200, body: { kind: "revalidate", code, domains } };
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
