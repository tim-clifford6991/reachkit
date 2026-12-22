// Issue 1550 — the one read the Technical issues view makes.
//
// The checks waiting on the customer, from the report Overview's needs-you
// reads them from (`readWaitingIssues`), so an item there and this view hold
// the same issues. The store is imported at the call, because it resolves
// `@/lib/db`.
import { cache } from "react";
import type { BlogLink } from "@/lib/site-profile/blog-link";
import { requireSetUpAccount } from "../_session/account";
import type { IssuesReading } from "../_overview/alerts";
import { spare } from "../_session/demo";

/** `reading` is `null` where the stored report could not be read; `blog` where the main site links the hosted blog
 *  or none is live. The session is read first and outside that, so its redirect to sign-in or setup stands. */
export const readIssues = cache(async function readIssues(): Promise<{ reading: IssuesReading | null; blog: BlogLink | null }> {
  const account = await requireSetUpAccount();
  const site = { siteId: account.siteId, timeZone: account.timeZone, domain: account.domain };
  const [reading, blog] = await Promise.all([
    import("../_overview/store").then(({ readWaitingIssues }) => readWaitingIssues(site)).catch(spare(null)),
    import("@/lib/site-profile/blog-link").then(({ readBlogLink }) => readBlogLink(site)).catch(spare(null)),
  ]);
  return { reading, blog };
});
