// SPEC §5: a website corrected before its address was ever live leaves no topic and no page of the old one waiting for the new one.
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { GAVE_UP } from "@/lib/generate/cost";
import { ofItsOwn } from "@/lib/generate/store";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { recordOpsEvent } from "@/lib/ops/events";
import { transition } from "@/lib/publish/machine";
import { WEBSITE_LEFT } from "@/lib/publish/record/needs-you";

/** Ends what was planned or written from a pass of another website than the site's own. A second run finds nothing left to end.
 *  Only where the address stands under the website: a live address that stayed behind keeps its pages. A topic with a published page keeps it and its waiting version. */
export async function leaveWebsite(siteId: string): Promise<void> {
  const site = await dbAdmin().from("sites").select("domain, destinations(hostname, deleted_at)").eq("id", siteId).limit(1);
  if (site.error !== null) throw new Error(`leaveWebsite: ${site.error.message}`);
  const domain = site.data[0]?.domain ?? null, host = site.data[0]?.destinations.find((one) => one.deleted_at === null)?.hostname ?? "";
  if (domain === null || !host.endsWith(`.${domain}`)) return;

  const held = await everyRow(() => dbAdmin().from("opportunities").select("id, target_query, scan_id, status, scans(domain)").eq("site_id", siteId).in("status", ["open", "queued", "dismissed"]).eq("stopped", false).order("id"));
  if (held.error !== null) throw new Error(`leaveWebsite: ${held.error.message}`);
  const published = await everyRow(() => dbAdmin().from("drafts").select("id, opportunity_id, publications!inner(id)").eq("site_id", siteId).order("id"));
  if (published.error !== null) throw new Error(`leaveWebsite: ${published.error.message}`);
  const kept = new Set((published.data ?? []).map((row) => row.opportunity_id));
  const away = (held.data ?? []).filter((row) => row.scans !== null && registrableDomain(row.scans.domain) !== domain);
  const left = away.filter((row) => !kept.has(row.id));
  if (left.some((row) => row.status !== "dismissed")) {
    // Before the pages, so a page being written now is refused as it is saved.
    const gone = await dbAdmin()
      .from("opportunities")
      .update({ status: "dismissed", business_fit: null, plan_place: null, planned_for: null, plan_write_as: null, plan_reason: null })
      .eq("site_id", siteId).eq("stopped", false).in("status", ["open", "queued", "dismissed"])
      .in("scan_id", [...new Set(left.map((row) => row.scan_id))])
      .not("id", "in", `(${away.filter((row) => kept.has(row.id)).map((row) => row.id).join(",")})`);
    if (gone.error !== null) throw new Error(`leaveWebsite: ${gone.error.message}`);
    // Named in the ledger, so the same search is judged again for the website now, or for this one if they come back.
    const dismissed = left.map((row) => ({ id: row.id, query: row.target_query, into: null, by: "website_left" as const }));
    await recordOpsEvent("supply_pass", { tier: "deep", added: 0, derived: "not_run", because: "website_left", dismissed }, left[0]!.scan_id, siteId);
  }

  const ids = new Set(left.map((row) => row.id));
  const pages = await dbAdmin().from("drafts").select("id, opportunity_id, scheduled_for, meta").eq("site_id", siteId).in("state", ["planned", "generating", "in_review", "needs_attention"]);
  if (pages.error !== null) throw new Error(`leaveWebsite: ${pages.error.message}`);
  for (const page of pages.data) {
    if (page.opportunity_id === null || !ids.has(page.opportunity_id)) continue;
    // The date goes first, for the new website's first page; the row keeps which it was, so its spend still counts there.
    const meta = { ...(ofItsOwn(page.meta) as object | null), ...(page.scheduled_for === null ? {} : { [GAVE_UP]: page.scheduled_for }) };
    const freed = await dbAdmin().from("drafts").update({ scheduled_for: null, meta }).eq("id", page.id);
    if (freed.error !== null) throw new Error(`leaveWebsite: ${freed.error.message}`);
    await transition(page.id, "skipped", { kind: "system", job: "draft/generate" }, { reason: WEBSITE_LEFT });
  }
}
