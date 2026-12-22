// BUILD §9 — the one place a page's public address is composed, always on the customer's own host. A second composer
// would let the calendar, the mail and the check disagree. The host itself is `label.ts`'s `hostFor`.

/** A hosted page's public address on its host, which delivery, the canonical link and `publications.live_url` read. */
export function liveUrlOnHost(a: { host: string; slug: string }): string {
  return `https://${a.host}/${a.slug}`;
}
