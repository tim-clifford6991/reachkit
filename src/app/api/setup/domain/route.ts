// src/app/api/setup/domain/route.ts — BUILD §4.3
//
// The one question a browser cannot answer for itself: does this address resolve in DNS? "Reaching"
// is exactly that — a site that is new, thin, unbuilt, coming-soon or blocking our fetcher resolves
// and is accepted — so this route asks `websiteResolves`, with or without `www.`, and nothing else. It
// fetches nothing, measures nothing and spends nothing.
//
// It answers with the current report for the domain in the same breath, because a founder who
// changes their site address needs the market card re-derived against the new one and that is the
// same round trip. The read is `_setup/provider.ts`'s `readReportFor`, which reads the stored
// report through `@/lib/scan/report`'s `readCurrentReport` and answers `null` for an address the
// product has not measured. Nothing here claims a report was found.
import { adapter } from "../../_adapter";
import { currentSession } from "@/lib/account/identity";
import { websiteResolves } from "@/lib/site-address";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { readLocaleFor, readPlaceFor, readReportFor } from "@/app/(account)/setup/_setup/provider";
import type { ReportFacts } from "@/lib/market/setup/state";

const BAD_REQUEST = 400;
const UNAUTHENTICATED = 401;

export interface ResolveDomainResponse {
  /** The canonical form of what was asked about, or `null` when the value
   *  is not a domain name at all. */
  domain: string | null;
  resolves: boolean;
  /** A completed report for this address, or `null` where the product holds none. */
  report: ReportFacts | null;
  /** The country and language read for this address, as `localeKey` spells it: what the site step's
   * question is then filled with. */
  locale: string;
  /** The city or area read for this address, empty for none: what the site step's second question
   * is then filled with. */
  place: string;
}

export const POST = adapter(
  "POST /api/setup/domain",
  async (request: Request): Promise<Response> => {
    if ((await currentSession()) === null) return Response.json({ error: "unauthenticated" }, { status: UNAUTHENTICATED });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "malformed_body" }, { status: BAD_REQUEST });
    }
    const host = (body as { host?: unknown } | null)?.host;
    if (typeof host !== "string") {
      return Response.json({ error: "malformed_body" }, { status: BAD_REQUEST });
    }

    const domain = registrableDomain(host);
    if (domain === null) {
      const answer: ResolveDomainResponse = { domain: null, resolves: false, report: null, locale: await readLocaleFor(""), place: "" };
      return Response.json(answer);
    }

    const answer: ResolveDomainResponse = {
      domain,
      resolves: await websiteResolves(domain),
      // Nothing is presented as measured for a domain nobody has measured — which is what this seam
      // answering `null` means, not a value withheld.
      report: await readReportFor(domain),
      locale: await readLocaleFor(domain),
      place: await readPlaceFor(domain),
    };
    return Response.json(answer);
  }
);
