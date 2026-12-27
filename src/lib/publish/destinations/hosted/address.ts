// BUILD §9 — the one place a page's public address is composed, always on the customer's own host. A second composer
// would let the calendar, the mail and the check disagree. The host itself is `label.ts`'s `hostFor`.

import { env } from "@/lib/config/env";
import { isTestCustomer, testPagePath } from "@/lib/test-customer/mark";

/** A hosted page's public address on its host, which delivery, the canonical link and `publications.live_url` read. */
export function liveUrlOnHost(a: { host: string; slug: string }): string {
  if (isTestCustomer(a.host)) return `${env.NEXT_PUBLIC_APP_URL}${testPagePath(a.host, a.slug)}`;
  return `https://${a.host}/${a.slug}`;
}
