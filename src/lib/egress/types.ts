// BUILD §6.4 — the egress module's declared shapes. src/lib/egress/types.ts
//
// `FetchOutcome` is `safeFetch`'s return type: a discriminated union, never a thrown error, so a
// caller can distinguish "could not determine" from "read it and it contained nothing".
//
// `headers` is on the `ok` arm only, and is required there. The indexability check reads
// `X-Robots-Tag`, which is a *response header* and cannot be recovered from the document: a page
// marked `noindex` by header alone and one marked by nothing at all are the same string. An
// optional field would let a caller read "no header" where the truth is "this outcome never carried
// them" — so every producer of this arm supplies the map, lowercased by Node's own parser, and a
// repeated header arrives comma-joined exactly as Node joins it.
export type FetchOutcome =
  | { ok: true; status: number; url: string; html: string; bytes: number; readAt: Date;
      headers: Readonly<Record<string, string>>;
      /** The body as received, before the UTF-8 decode `html` is. Present only when the caller
       * asked for it (`keepRaw`, the free scan's logo read). */
      raw?: Buffer }
  | { ok: false; reason: 'dns' | 'refused' | 'timeout' | 'too_large' | 'blocked_by_policy'
              | 'robots_disallowed' | 'status'; status?: number; url: string; readAt: Date;
      /** With `refused`: the server took the connection, and then its certificate is not one for this address, or it broke
       * off. Absent where nothing took it, so only then may a caller say that nothing answers here. */
      connected?: true }

/** Declared here because `readRobots` produces it and this is the one module that reads a
 * `robots.txt`. The measured robots shape is declared here for `measureDomain`, `verdictOf` and
 * the hosted document alike. It is a parse of a fetched document, never a judgement about it: what
 * each rule means is its reader's. */
/** One `Allow` or `Disallow` line: `*` and a trailing `$` are its only
 *  pattern characters (RFC 9309 §2.2.3). */
export interface RobotsRule {
  allow: boolean
  pattern: string
}

export interface RobotsPolicy {
  ok: true
  origin: string
  readAt: Date
  /** True where the document tells *every* reader not to crawl. */
  disallowsAll: boolean
  /** Per user-agent token, whether this document disallows it at the origin root. Keyed by the
   * token as written in the document, lowercased; the closed set the product counts over is
   * `AI_READER_AGENTS` and is applied by the caller, not here. One refinement (`robots.ts`): a
   * document token that names an answer reader or a training crawler — compared case-insensitively
   * — is keyed by the pinned spelling, so the caller reads it by the pin. */
  disallowedAgents: Readonly<Record<string, boolean>>
  /** Sitemap declarations found in the document, in the order they appeared. */
  sitemaps: readonly string[]
  /** Per product token, lowercased, the `Allow`/`Disallow` lines of each group naming it, which are
   * read as one (RFC 9309 §2.2.1) — so a path other than the root can be decided. Absent on a policy built
   * without them, where `disallowedAgents` and `disallowsAll` decide every path. */
  rules?: Readonly<Record<string, readonly (readonly RobotsRule[])[]>>
  /** Per product token, lowercased, the `Crawl-delay` its group declared, in seconds as written.
   * Not RFC 9309; honoured by the site-profile crawl, capped. */
  crawlDelaySeconds?: Readonly<Record<string, number>>
  /** True where the origin answered 404 or an equivalent "no robots.txt". That is a *read* with
   * nothing in it — `zero`, not `undeterminable` — and the distinction is the reason this field
   * exists rather than a null policy. */
  absent: boolean
}

/** What a report keeps of the access rules: every reader's verdict, never the raw lines, which repeat per reader and can run to megabytes. */
export type AccessRules = Pick<RobotsPolicy, "origin" | "absent" | "disallowsAll" | "disallowedAgents">
