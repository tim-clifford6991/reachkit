// BUILD §6.4 src/lib/egress/robots.ts — `readRobots`, robots.txt and its per-agent verdicts.
//
// Reads one origin's `/robots.txt` through `safeFetch` — the robots document
// itself is the one fetch not gated by robots (`respectRobots: false`), or
// nothing could ever be read — and parses it group by group (RFC 9309) into
// the `RobotsPolicy` declared in `types.ts`. It is a parse of a fetched
// document, never a judgement about it: what each verdict means for the
// blocked-readers count is `src/lib/measure/verdict.ts`'s.
//
// Three answers, never collapsed:
//   - could not read it at all (transport failure, policy refusal, 5xx,
//     429) → `{ ok: false, reason }` — "could not determine". `safeFetch`
//     treats this as no policy known and never fabricates a disallow.
//   - read it and the origin has none (404 or any other 4xx, RFC 9309 §2.3.1.3 "unavailable") → a
//     policy with `absent: true` and empty verdicts — a read with nothing in it, a zero.
//   - read it and it says something (2xx) → `absent: false`, verdicts filled.
//
// **Keying of `disallowedAgents` (chosen here, recorded once).** Keyed by the token as written in
// the document, lowercased; the closed set `AI_READER_AGENTS` is applied by the caller, not here.
// The caller that applies it (`verdict.ts`) reads the map by the pinned spelling (`GPTBot`, not
// `gptbot`). Both are honoured: a document token that names a pinned reader — matched
// case-insensitively, as RFC 9309 requires of product tokens — is keyed by the pinned spelling;
// every other token is keyed lowercased. The membership list is read from `constants.ts`, never
// restated here.
//
// Verdicts are at the origin root (`/`); longest-match wins, `Allow` wins a tie, `*` and `$` are
// the only pattern characters (RFC 9309 §2.2.2–2.2.3). The merged rules themselves are kept too, so
// `robotsAllows` can decide any other path by the same rule, and each group's `Crawl-delay` is kept
// for the site-profile crawl to pace itself by.
import { AI_READER_AGENTS, AI_TRAINING_CRAWLERS } from "@/lib/config/constants";
import { memoiseRobots } from "./robots-memo";
import { safeFetch } from "./safe-fetch";
import type { RobotsPolicy, RobotsRule } from "./types";

type Rule = RobotsRule;
type Group = { agents: Set<string>; rules: Rule[]; crawlDelay?: number };

/** The parsed verdicts of one document — everything in `RobotsPolicy` that
 *  comes from the text rather than from the fetch. Exported for direct
 *  parser tests; production callers use `readRobots`. */
export type RobotsVerdicts = Pick<
  RobotsPolicy,
  "disallowsAll" | "disallowedAgents" | "sitemaps" | "rules" | "crawlDelaySeconds"
>;

const ROOT_PATH = "/";

/** Google reads this much of a robots.txt and ignores the rest: https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec */
const READ_BYTES = 500 * 1024;

/** The part of the document that is read. A line cut in two is left out: half a rule may shut out far more than the whole one. */
function readPart(text: string): string {
  if (text.length * 3 <= READ_BYTES) return text;
  const bytes = Buffer.from(text);
  if (bytes.length <= READ_BYTES) return text;
  const read = bytes.subarray(0, READ_BYTES);
  return read.subarray(0, read.lastIndexOf("\n") + 1).toString();
}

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

/** Longest matching rule decides; an `Allow` wins a tie; no match is `undefined`, which allows. */
function deciding(rules: Iterable<Rule | undefined>, path: string): Rule | undefined {
  let best: Rule | undefined;
  for (const rule of rules) {
    if (rule === undefined || rule.pattern === "") continue; // `Disallow:` with no value disallows nothing
    if (!patternMatches(rule.pattern, path)) continue;
    if (
      best === undefined ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best;
}

const disallows = (rule: Rule | undefined): boolean => rule !== undefined && !rule.allow;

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

  for (const rawLine of readPart(text).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const comment = rawLine.indexOf("#");
    const line = (comment < 0 ? rawLine : rawLine.slice(0, comment)).trim();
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
        current = { agents: new Set(), rules: [] };
        groups.push(current);
      }
      current.agents.add(token);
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

  // RFC 9309 §2.2.1: groups naming the same token are merged. A token keeps its groups and never a copy of their
  // rules, and each group is decided once, so the work and the memory stay in step with the document's length.
  const groupsByToken = new Map<string, Group[]>();
  const crawlDelaySeconds: Record<string, number> = {};
  for (const group of groups) {
    for (const agent of group.agents) {
      const existing = groupsByToken.get(agent);
      if (existing) existing.push(group);
      else groupsByToken.set(agent, [group]);
      // Merged groups keep the longest delay any of them asked for.
      if (group.crawlDelay !== undefined) {
        crawlDelaySeconds[agent] = Math.max(crawlDelaySeconds[agent] ?? 0, group.crawlDelay);
      }
    }
  }

  const atRoot = new Map(groups.map((group) => [group, deciding(group.rules, ROOT_PATH)]));
  const disallowedAgents: Record<string, boolean> = {};
  const rules: [string, readonly (readonly Rule[])[]][] = [];
  for (const [token, named] of groupsByToken) {
    disallowedAgents[PINNED_BY_LOWER.get(token) ?? token] = disallows(deciding(named.map((group) => atRoot.get(group)), ROOT_PATH));
    rules.push([token, named.map((group) => group.rules)]);
  }

  return {
    disallowsAll: disallowedAgents["*"] === true,
    disallowedAgents: Object.freeze(disallowedAgents),
    sitemaps: Object.freeze(sitemaps),
    rules: Object.freeze(Object.fromEntries(rules)),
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

/** The line that keeps a reader out, and the group it stands in: the reader's own token, lowercased, or `*`. */
export interface RobotsBlock {
  readonly agent: string;
  readonly pattern: string;
}

/** The `Disallow` that decides `path` for a reader known by `tokens`; `null` where the document lets it in. */
export function robotsBlock(policy: RobotsPolicy, tokens: readonly string[], path: string): RobotsBlock | null {
  const agent = policy.rules === undefined ? undefined : groupKey(policy.rules, tokens);
  if (agent === undefined) return null;
  const at = path === "" ? ROOT_PATH : path;
  const rule = deciding((policy.rules?.[agent] ?? []).map((group) => deciding(group, at)), at);
  return rule === undefined || rule.allow ? null : { agent, pattern: rule.pattern };
}

/**
 * Whether this document lets a reader known by `tokens` fetch `path` — the
 * path and query of the address, as RFC 9309 §2.2.2 matches them.
 *
 * A policy that carries no rules (one built by hand) is decided at the root: the named verdict,
 * else the wildcard's.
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
  return robotsBlock(policy, tokens, path) === null;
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
 * `readRobots(origin)`. Never throws.
 *
 * **Read once per origin per scan**. Inside a cost context the answer is memoised for that
 * context's lifetime; outside one — a direct call, the publish verifier, a test — this is
 * `readOrigin` and nothing else, with no lookup, no write and no behaviour change.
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
