// BUILD §5 — the Vercel Domains API, and the one place its token is read.
// A CNAME to a project that does not list the hostname gets Vercel's 404, so adding it on save is what makes the record serve.
// The token goes into one `Authorization` header and is never logged, returned, thrown or stored; `safeFetch` logs no header.
// `respectRobots: false`: `robots.txt` governs crawling, not an API we hold a credential for.
// The result has no member a vendor message could travel in, so a failure stays the destination's own health state (§5).
// Absent bindings are an answer, not a throw: the destination stays "waiting for DNS" instead of failing the submit.
import { env } from "@/lib/config/env";
import { safeFetch } from "@/lib/egress";
import { isBareName } from "@/lib/market/homepage";

/** Declared beside its one caller: an address a vendor owns is not one of this product's pins. */
const VERCEL_API = "https://api.vercel.com";

/** Adding a domain to a project. v10 is the current revision of the add
 *  call and the one that answers with the domain's verification state. */
const ADD_PATH = (projectId: string): string => `/v10/projects/${projectId}/domains`;

/** Reading one of a project's domains back, or removing it. v9 is the
 *  current revision of both single-domain calls. */
const READ_PATH = (projectId: string, hostname: string): string =>
  `/v9/projects/${projectId}/domains/${hostname}`;

/** Whether a domain's records point at Vercel; the domain's own, whatever project lists it. */
const CONFIG_PATH = (hostname: string): string => `/v6/domains/${hostname}/config`;

/** Asking Vercel to look for the ownership record now; nothing else makes it look. */
const VERIFY_PATH = (projectId: string, hostname: string): string => `${READ_PATH(projectId, hostname)}/verify`;

/** Vercel answers a verify whose record is missing or wrong with 400. */
const NOT_PROVEN = 400;

/** Vercel answers a domain another project holds with 409. Named because
 *  the arm matters: our own project holding it already is the idempotent
 *  case, and the read below is what tells the two apart. */
const CONFLICT = 409;

/** Vercel answers a hostname the project no longer lists with 404. */
const NOT_FOUND = 404;

/**
 * What the project's domain list says about one hostname.
 *
 * `attached` is "this project serves this hostname"; `verified` is ownership
 * only (no TXT challenge is pending), never that the customer's record
 * resolves, so the caller reads public DNS before calling a host live.
 *
 * The `ok: false` arm carries a token and never a payload. `not_configured`
 * is a deployment with no token bound; `elsewhere` is a hostname another
 * project holds, which is the one refusal a customer could act on; and
 * `no_answer` covers every way the call did not complete.
 */
export type DomainState =
  | { ok: true; attached: true; verified: boolean; challenge: TxtChallenge | null }
  | { ok: false; because: "not_configured" | "elsewhere" | "no_answer" };

/** Read per call and never held. The team is optional: a personal account's project needs none. */
function credentials(): { token: string; projectId: string; teamId: string | null } | null {
  const token = env.VERCEL_API_TOKEN;
  const projectId = env.VERCEL_PROJECT_ID;
  if (token === undefined || projectId === undefined) return null;
  return { token, projectId, teamId: env.VERCEL_TEAM_ID ?? null };
}

/** A team-owned project answers 403 to a call that does not name its team, so `?teamId=` rides on every call. */
function urlFor(path: string, teamId: string | null): string {
  const url = new URL(path, VERCEL_API);
  if (teamId !== null) url.searchParams.set("teamId", teamId);
  return url.toString();
}

/** Yes or no, never the values: a deployment that cannot verify any host says so instead of reading as a vendor that did not answer. */
export function domainsConfigured(): boolean {
  return credentials() !== null;
}

/** Not exported: a header a caller could build is a header a caller could log. */
function authorization(token: string): string {
  return `Bearer ${token}`;
}

/** The record Vercel asks for to prove the address is the customer's: data to copy, never a sentence. */
export interface TxtChallenge {
  type: string;
  name: string;
  value: string;
}

/** A body without `verified` is `false`, which holds the customer at "waiting for DNS" rather than claiming a live page;
 *  the challenge is the first `verification` entry with a name and a value, read from the same body. */
function stateIn(body: unknown): { ok: true; attached: true; verified: boolean; challenge: TxtChallenge | null } {
  const b = typeof body === "object" && body !== null ? (body as { verified?: unknown; verification?: unknown }) : {};
  const entries = Array.isArray(b.verification) ? (b.verification as { type?: unknown; domain?: unknown; value?: unknown }[]) : [];
  const first = entries.find((e) => typeof e?.type === "string" && typeof e.domain === "string" && typeof e.value === "string");
  const challenge = first === undefined ? null : { type: String(first.type), name: String(first.domain), value: String(first.value) };
  return { ok: true, attached: true, verified: b.verified === true, challenge };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** `listed` once Vercel was asked to verify it. Only its refusal keeps the challenge on screen: a silent verify may be a
 *  record already added, so it is `no_answer`. */
async function verifyListed(hostname: string, listed: Extract<DomainState, { ok: true }>, held: NonNullable<ReturnType<typeof credentials>>): Promise<DomainState> {
  const outcome = await safeFetch(urlFor(VERIFY_PATH(held.projectId, hostname), held.teamId), {
    method: "POST",
    respectRobots: false,
    headers: { Authorization: authorization(held.token), Accept: "application/json" },
  });
  if (!outcome.ok) return { ok: false, because: "no_answer" };
  if (outcome.status === NOT_PROVEN) return listed;
  if (outcome.status < 200 || outcome.status >= 300) return { ok: false, because: "no_answer" };
  // This answer carries no challenge, so an unverified one keeps the list's.
  const now = stateIn(parseJson(outcome.html));
  return now.verified ? now : listed;
}

/**
 * Adds the hostname to this project's domain list, idempotently: a repeat is Vercel's 409, which the read turns into the
 * same `attached` answer. With `redirect`, the host only sends its visitors there. One listed and unverified is verified in the same call. Vercel issues the certificate itself once the customer's record resolves to it.
 */
export async function addProjectDomain(hostname: string, redirect?: string): Promise<DomainState> {
  const held = credentials();
  if (held === null) return { ok: false, because: "not_configured" };

  const outcome = await safeFetch(urlFor(ADD_PATH(held.projectId), held.teamId), {
    method: "POST",
    respectRobots: false,
    headers: {
      Authorization: authorization(held.token),
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: hostname, ...(redirect === undefined ? {} : { redirect, redirectStatusCode: 308 }) }),
  });

  if (!outcome.ok) return { ok: false, because: "no_answer" };

  const added = outcome.status >= 200 && outcome.status < 300;
  if (!added && outcome.status !== CONFLICT) return { ok: false, because: "no_answer" };
  // A conflict is our own project or another one; only the read can tell.
  const listed = added ? stateIn(parseJson(outcome.html)) : await projectDomainState(hostname);
  return listed.ok && !listed.verified ? verifyListed(hostname, listed, held) : listed;
}

/** The vendor's own answer about its list, never an inference from what we sent. */
export async function projectDomainState(hostname: string): Promise<DomainState> {
  const held = credentials();
  if (held === null) return { ok: false, because: "not_configured" };

  const outcome = await safeFetch(urlFor(READ_PATH(held.projectId, hostname), held.teamId), {
    respectRobots: false,
    headers: { Authorization: authorization(held.token), Accept: "application/json" },
  });

  if (!outcome.ok) return { ok: false, because: "no_answer" };
  if (outcome.status >= 200 && outcome.status < 300) {
    return stateIn(parseJson(outcome.html));
  }
  // Only "not on our list" means another project holds it; any other error says nothing about who does.
  return { ok: false, because: outcome.status === NOT_FOUND ? "elsewhere" : "no_answer" };
}

/** Whether the domain's records point here; `null` where the vendor did not say. */
export async function domainPointsHere(hostname: string): Promise<boolean | null> {
  const held = credentials();
  if (held === null) return null;
  const outcome = await safeFetch(urlFor(CONFIG_PATH(hostname), held.teamId), {
    respectRobots: false,
    headers: { Authorization: authorization(held.token), Accept: "application/json" },
  });
  if (!outcome.ok || outcome.status < 200 || outcome.status >= 300) return null;
  const { misconfigured } = (parseJson(outcome.html) ?? {}) as { misconfigured?: unknown };
  return typeof misconfigured === "boolean" ? !misconfigured : null;
}

/** Takes the hostname off this project's list, so it no longer serves here; a hostname already off it is the same done. */
export async function removeProjectDomain(hostname: string): Promise<{ ok: boolean }> {
  const held = credentials();
  // A deployment with no token never added a hostname, so it has none to take off.
  if (held === null) return { ok: true };
  if (isBareName(hostname) && !(await removeProjectDomain(`www.${hostname}`)).ok) return { ok: false };

  const outcome = await safeFetch(urlFor(READ_PATH(held.projectId, hostname), held.teamId), {
    method: "DELETE",
    respectRobots: false,
    headers: { Authorization: authorization(held.token), Accept: "application/json" },
  });

  if (!outcome.ok) return { ok: false };
  return { ok: (outcome.status >= 200 && outcome.status < 300) || outcome.status === NOT_FOUND };
}

/** One call to Vercel's API for the team, for `registrar.ts`: the status and the parsed body, or `null` where no answer came. Throws with no token bound. */
export async function vercelAnswer(method: "GET" | "POST" | "PATCH", path: string, body?: Record<string, unknown>): Promise<{ status: number; body: unknown } | null> {
  const held = credentials();
  if (held === null) throw new Error("vercel: no token is bound");
  const outcome = await safeFetch(urlFor(path, held.teamId), {
    method,
    respectRobots: false,
    timeoutMs: 15_000,
    headers: { Authorization: authorization(held.token), Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return outcome.ok ? { status: outcome.status, body: parseJson(outcome.html) } : null;
}
