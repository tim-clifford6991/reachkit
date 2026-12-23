// SPEC §6 (2026-09-20, #908) measure (d) — the one read the *AI engines on
// your blog* card makes.
//
// The typed seam behind which this card's data sits, built exactly like
// `answers-provider.ts` beside it and for the same two reasons: the
// session's account decides whose counts these are; and no module fetches for itself — the page
// calls this once and the card is a pure function of what it returns.
//
// `@/lib/publish/reads/facts` is imported **at the call**, never at the top: it
// resolves `@/lib/db`, which parses the deployment's own bindings at module
// load.
import { cache } from "react";
import { BLOG_READS_WINDOW_D } from "@/lib/config/constants";
import { requireSetUpAccount } from "../_session/account";
import { assembleBlogReads, type BlogReadsModel } from "@/lib/publish/reads/model";

export const readBlogReads = cache(async function readBlogReads(windowDays: number = BLOG_READS_WINDOW_D): Promise<BlogReadsModel> {
  const account = await requireSetUpAccount();
  const { readBlogReadFacts } = await import("@/lib/publish/reads/facts");
  const { now } = await import("@/lib/config/now");
  const at = now();
  return assembleBlogReads(
    await readBlogReadFacts({ siteId: account.siteId }, at, windowDays),
    windowDays,
    at
  );
});

