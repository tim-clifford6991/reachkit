// A report's share picture: the domain, its score and its band. No number where the address does not parse, the
// report was removed or measured none, or the store does not answer.
import { copy } from "@/lib/presentation/copy";
import { SCORE_BANDS } from "@/lib/presentation/bands";
import { parseDomain, type CanonicalDomain } from "@/lib/scan/domain";
import { isDomainRemoved } from "@/lib/scan/removal";
import { readCurrentReport, type StoredReport } from "@/lib/scan/report";
import { shownReading } from "@/lib/scan/shown-score";
import { HeadlineCard, ReportCard, drawn } from "../../../_seo/og-card";
import { OG_SIZE } from "../../../_seo/picture";
import { fixtureStateFor } from "../../../scan/[domain]/_fixture/states";

export const dynamic = "force-dynamic";

async function reportOf(domain: CanonicalDomain): Promise<StoredReport | null> {
  const fixture = fixtureStateFor(domain);
  if (fixture !== null) return fixture.kind === "report" ? fixture.report : null;
  try {
    const [removed, report] = await Promise.all([isDomainRemoved(domain), readCurrentReport(domain)]);
    return removed ? null : report;
  } catch {
    return null;
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ domain: string }> }): Promise<Response> {
  const parsed = parseDomain((await params).domain);
  // Words that are no domain are not drawn on our card.
  if (!parsed.ok) return new Response(null, { status: 404 });
  const reading = shownReading(await reportOf(parsed.domain), new Date());
  return drawn(
    reading.kind === "unmeasured" ? (
      <HeadlineCard headline={parsed.domain} />
    ) : (
      <ReportCard domain={parsed.domain} score={reading.value.score} band={copy(SCORE_BANDS[reading.value.band])} />
    ),
    OG_SIZE,
    // Asked again each time, so a removed report's score is gone at once.
    { "Cache-Control": "public, max-age=0, must-revalidate" }
  );
}
