// BUILD §6.4
// src/lib/egress/robots.ts — `readRobots`, robots.txt and its per-agent
// verdicts (BP-006 `## Public interface`, issue #22).
//
// Reads one origin's `/robots.txt` through `safeFetch` — the robots document
// itself is the one fetch not gated by robots (`respectRobots: false`), or
// nothing could ever be read — and parses it group by group (RFC 9309) into
// the `RobotsPolicy` declared in `types.ts`. It is a parse of a fetched
// document, never a judgement about it: what each verdict means for the
// blocked-readers count is `src/lib/measure/verdict.ts`'s.
//
// Three answers, never collapsed (BP-006 error behaviour):
//   - could not read it at all (transport failure, policy refusal, 5xx,
//     429) → `{ ok: false, reason }` — "could not determine". `safeFetch`
//     treats this as no policy known and never fabricates a disallow.
//   - read it and the origin has none (404 or any other 4xx, RFC 9309
//     §2.3.1.3 "unavailable") → a policy with `absent: true` and empty
//     verdicts — a read with nothing in it, REQ-004 c7's zero.
//   - read it and it says something (2xx) → `absent: false`, verdicts filled.
//
// **Keying of `disallowedAgents` (chosen here, recorded once).** BP-006 says
// "keyed by the token as written in the document, lowercased" and that the
// closed set `AI_READER_AGENTS` "is applied by the caller, not here". The
// caller that applies it (`verdict.ts`) reads the map by the pinned
// spelling (`GPTBot`, not `gptbot`). Both are honoured: a document token
// that names a pinned reader — matched case-insensitively, as RFC 9309
// requires of product tokens — is keyed by the pinned spelling; every other
// token is keyed lowercased. The membership list is read from
// `constants.ts`, never restated here (ADR-022, ADR-090).
//
// Verdicts are at the origin root (`/`); longest-match wins, `Allow` wins a
// tie, `*` and `$` are the only pattern characters (RFC 9309 §2.2.2–2.2.3).
// The merged rules themselves are kept too (issue 610), so `robotsAllows`
// can decide any other path by the same rule, and each group's
// `Crawl-delay` is kept for the site-profile crawl to pace itself by.
import { AI_READER_AGENTS, AI_TRAINING_CRAWLERS } from "@/lib/config/constants";
import { memoiseRobots } from "./robots-memo";
import { safeFetch } from "./safe-fetch";
import type { RobotsPolicy, RobotsRule } from "./types";

type Rule = RobotsRule;
type Group = { agents: string[]; rules: Rule[]; crawlDelay?: number };

/** The parsed verdicts of one document — everything in `RobotsPolicy` that
 *  comes from the text rather than from the fetch. Exported for direct
 *  parser tests; production callers use `readRobots`. */
export type RobotsVerdicts = Pick<
  RobotsPolicy,
  "disallowsAll" | "disallowedAgents" | "sitemaps" | "rules" | "crawlDelaySeconds"
>;

const ROOT_PATH = "/";

const PINNED_BY_LOWER: ReadonlyMap<string, string> = new Map(
  [...AI_READER_AGENTS, ...AI_TRAINING_CRAWLERS].map((token) => [token.toLowerCase(), token] as const)
);

/** RFC 9309 §2.2.3: `*` matches any run of characters, a trailing `$`
 *  anchors the end; everything else is literal. Anchored at the start.
 *  A left-to-right walk, so the work stays in step with the path's length. */
function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  const first = parts[0] ?? "";
  if (parts.length === 1) return anchored ? path === first : path.startsWith(first);
  if (!path.startsWith(first)) return false;
  let at = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts[parts.length - 1] ?? "";
  return anchored ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}

/** Longest matching rule decides; an `Allow` wins a tie; no match allows. */
function pathDisallowed(rules: readonly Rule[], path: string): boolean {
  let best: Rule | undefined;
  for (const rule of rules) {
    if (rule.pattern === "") continue; // `Disallow:` with no value disallows nothing
    if (!patternMatches(rule.pattern, path)) continue;
    if (
      best === undefined ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best !== undefined && !best.allow;
}

function rootDisallowed(rules: readonly Rule[]): boolean {
  return pathDisallowed(rules, ROOT_PATH);
}

/** Product token of a `User-agent:` value — the part before any `/`,
 *  lowercased (RFC 9309 §2.2.1: tokens compare case-insensitively). The one
 *  place the key format is decided: `safe-fetch.ts` reads the map back with
 *  this same function, so the two can never disagree about a key. */
export function productToken(value: string): string {
  return (value.split("/")[0] ?? "").trim().toLowerCase();
}

/** Parses one robots.txt body into its origin-root verdicts. Pure. */
export function parseRobotsTxt(text: string): RobotsVerdicts {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "sitemap") {
      if (value !== "") sitemaps.push(value);
      continue; // group-independent, and never fetched (BUILD §17: no sitemap reader)
    }
    if (key === "user-agent") {
      const token = productToken(value);
      if (token === "") continue;
      if (current === null || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(token);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current === null) continue; // rules before any group are ignored (RFC 9309 §2.2.1)
    if (key === "allow" || key === "disallow") {
      current.rules.push({ allow: key === "allow", pattern: value });
    } else if (key === "crawl-delay") {
      const seconds = Number(value);
      if (value !== "" && Number.isFinite(seconds) && seconds >= 0) current.crawlDelay = seconds;
    }
    // any other key: unknown directive, ignored
  }

  // RFC 9309 §2.2.1: groups naming the same token are merged.
  const rulesByToken = new Map<string, Rule[]>();
  const crawlDelaySeconds: Record<string, number> = {};
  for (const group of groups) {
    for (const agent of group.agents) {
      const existing = rulesByToken.get(agent);
      if (existing) existing.push(...group.rules);
      else rulesByToken.set(agent, [...group.rules]);
      // Merged groups keep the longest delay any of them asked for.
      if (group.crawlDelay !== undefined) {
        crawlDelaySeconds[agent] = Math.max(crawlDelaySeconds[agent] ?? 0, group.crawlDelay);
      }
    }
  }

  const disallowedAgents: Record<string, boolean> = {};
  for (const [token, rules] of rulesByToken) {
    disallowedAgents[PINNED_BY_LOWER.get(token) ?? token] = rootDisallowed(rules);
  }
  const wildcard = rulesByToken.get("*");

  return {
    disallowsAll: wildcard !== undefined && rootDisallowed(wildcard),
    disallowedAgents: Object.freeze(disallowedAgents),
    sitemaps: Object.freeze(sitemaps),
    rules: Object.freeze(Object.fromEntries(rulesByToken)),
    crawlDelaySeconds: Object.freeze(crawlDelaySeconds),
  };
}

const ABSENT_VERDICTS: RobotsVerdicts = Object.freeze({
  disallowsAll: false,
  disallowedAgents: Object.freeze({}),
  sitemaps: Object.freeze([]),
  rules: Object.freeze({}),
  crawlDelaySeconds: Object.freeze({}),
});

/** The group that speaks to this reader: the first of `tokens` a group
 *  names, else the wildcard (RFC 9309 §2.2.1). `undefined` where neither
 *  exists. `tokens` are tried in order and compared lowercased. */
function groupKey(
  record: Readonly<Record<string, unknown>>,
  tokens: readonly string[]
): string | undefined {
  for (const token of tokens) {
    const key = productToken(token);
    if (key !== "" && Object.hasOwn(record, key)) return key;
  }
  return Object.hasOwn(record, "*") ? "*" : undefined;
}

/**
 * Whether this document lets a reader known by `tokens` fetch `path` — the
 * path and query of the address, as RFC 9309 §2.2.2 matches them.
 *
 * A policy that carries no rules (one built by hand, before issue 610) is
 * decided at the root, exactly as it always was: the named verdict, else
 * the wildcard's.
 */
export function robotsAllows(policy: RobotsPolicy, tokens: readonly string[], path: string): boolean {
  if (policy.rules === undefined) {
    for (const token of tokens) {
      const key = productToken(token);
      const pinned = PINNED_BY_LOWER.get(key) ?? key;
      const named = policy.disallowedAgents[pinned] ?? policy.disallowedAgents[token];
      if (named !== undefined) return !named;
    }
    return !policy.disallowsAll;
  }
  const key = groupKey(policy.rules, tokens);
  if (key === undefined) return true;
  return !pathDisallowed(policy.rules[key] ?? [], path === "" ? ROOT_PATH : path);
}

/** The `Crawl-delay` the group speaking to this reader declared, in
 *  milliseconds; `0` where it declared none. Uncapped — the cap is the
 *  caller's, because how long a reader is willing to wait is its own. */
export function crawlDelayMs(policy: RobotsPolicy, tokens: readonly string[]): number {
  const delays = policy.crawlDelaySeconds;
  if (delays === undefined) return 0;
  // The delay belongs to the group that decides this reader's rules: a
  // named group without a delay is not given the wildcard's.
  const key = policy.rules === undefined ? groupKey(delays, tokens) : groupKey(policy.rules, tokens);
  return key === undefined ? 0 : Math.round((delays[key] ?? 0) * 1000);
}

/**
 * BP-006 `readRobots(origin)`. Never throws.
 *
 * **Read once per origin per scan** (issue #73). Inside a cost context the
 * answer is memoised for that context's lifetime; outside one — a direct
 * call, the publish verifier, a test — this is `readOrigin` and nothing
 * else, with no lookup, no write and no behaviour change.
 *
 * The memo sits here rather than at `safe-fetch.ts`'s robots port because
 * two callers read the same origin during one pass: the port, on every page
 * fetch and every redirect hop, and `src/lib/measure/index.ts` directly for
 * the home document. A memo at the port would leave the second unmemoised
 * and "at most once" would be false by one.
 *
 * The key is `URL.origin`, so two spellings of one origin are one entry and
 * a malformed one never reaches the memo at all.
 */
export async function readRobots(origin: string): Promise<RobotsPolicy | { ok: false; reason: string }> {
  let base: URL;
  try {
    base = new URL(origin);
  } catch {
    return { ok: false, reason: `origin '${origin}' is not a URL` };
  }
  return memoiseRobots(base.origin, () => readOrigin(base));
}

/** One origin's document, fetched and parsed — the whole of what a read
 *  does, with nothing about how often it happens. */
async function readOrigin(base: URL): Promise<RobotsPolicy | { ok: false; reason: string }> {
  const outcome = await safeFetch(new URL("/robots.txt", base.origin).toString(), {
    respectRobots: false, // the robots document is the one fetch robots cannot gate
    userAgent: "reachkit-measure",
  });

  if (!outcome.ok) {
    return { ok: false, reason: `robots.txt could not be read: ${outcome.reason}` };
  }

  const { status, readAt } = outcome;
  const common = { ok: true as const, origin: base.origin, readAt };

  if (status >= 200 && status < 300) {
    return { ...common, absent: false, ...parseRobotsTxt(outcome.html) };
  }
  if (status >= 400 && status < 500 && status !== 429) {
    // RFC 9309 §2.3.1.3 "unavailable": a read with nothing in it.
    return { ...common, absent: true, ...ABSENT_VERDICTS };
  }
  // 5xx, 429, or anything else: the server did not tell us — undeterminable.
  return { ok: false, reason: `robots.txt answered status ${status}` };
}
