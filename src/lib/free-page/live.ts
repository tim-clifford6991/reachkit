// SPEC §5 *The first week*: the free page a buyer read before paying is the first page of their site, stored and never written again.
import { dbAdmin } from "@/lib/db";
import type { FirstPage } from "@/lib/first-page";
import { unmeasured } from "@/lib/measure/measured";
import { slugify } from "@/lib/opportunities/derive/candidate";
import { opportunityStore } from "@/lib/opportunities/store";
import { INTERRUPTED, stopReasonOf, WEBSITE_LEFT } from "@/lib/publish/record/needs-you";
import { finishedPage, TIER } from "./store";

/** The free page this site was bought from, or `null`; one whose website was changed at setup is no longer theirs. */
export async function boughtPage(siteId: string): Promise<{ scanId: string; page: FirstPage } | null> {
  if (siteId === "") return null;
  const { data, error } = await dbAdmin().from("sites").select("domain, scans!sites_provisioned_from_scan_id_fkey(id, tier, domain)").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`free-page.boughtPage: ${error.message}`);
  const site = data[0], scan = site?.scans;
  if (scan?.tier !== TIER || scan.domain !== site?.domain) return null;
  const page = await finishedPage(scan.id);
  return page === null ? null : { scanId: scan.id, page };
}

/** Whether a draft was ever made on the topic: a page the customer stopped is not brought back. One a dead run left, or a website since come back to, is no draft. */
async function drafted(opportunityId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("drafts").select("transitions").eq("opportunity_id", opportunityId);
  if (error !== null) throw new Error(`free-page.drafted: ${error.message}`);
  return data.some((row) => stopReasonOf(row.transitions) !== INTERRUPTED && !JSON.stringify(row.transitions).includes(`"${WEBSITE_LEFT}"`));
}

async function topicOf(siteId: string, question: string): Promise<{ id: string; status: string; stopped: boolean } | null> {
  const { data, error } = await dbAdmin().from("opportunities").select("id, status, stopped").eq("site_id", siteId).eq("target_query", question).eq("family", "write").limit(1);
  if (error !== null) throw new Error(`free-page.topicOf: ${error.message}`);
  return data[0] ?? null;
}

/** The stored page still owed as the site's first, as the topic it answers; `null` once it was drafted, or where there is none. */
export async function owedTopic(siteId: string, now: Date): Promise<string | null> {
  const bought = await boughtPage(siteId);
  if (bought === null) return null;
  const { page, scanId } = bought;
  let topic = await topicOf(siteId, page.question);
  if (topic === null) {
    await opportunityStore().insert({
      site_id: siteId,
      scan_id: scanId,
      type: "answer_page",
      family: "write",
      target_query: page.question,
      target_ref: page.question,
      proposed_slug: slugify(page.question, page.business.language),
      title: page.title,
      volume: null,
      evidence: { family: "write", query: page.question, volume: unmeasured("not_attempted", now), rival: null },
      acceptance: { form: "top20", query: page.question },
      // A page carries a band; no one measured this search, so it claims neither end.
      fit_band: "reach",
    });
    topic = await topicOf(siteId, page.question);
  }
  if (topic === null || topic.stopped || (await drafted(topic.id))) return null;
  // Ended with a website the customer came back to, not by them.
  if (topic.status === "dismissed") {
    const { error } = await dbAdmin().from("opportunities").update({ status: "open" }).eq("id", topic.id).eq("stopped", false);
    if (error !== null) throw new Error(`free-page.owedTopic: ${error.message}`);
    return topic.id;
  }
  return topic.status === "open" ? topic.id : null;
}

/** The stored page as the date's draft, at no cost, or `null` where this topic is not it. */
export async function draftOwed(a: { siteId: string; opportunity: { id: string; targetQuery: string | null }; publishDate: string }): Promise<string | null> {
  const bought = await boughtPage(a.siteId);
  if (bought === null || bought.page.question !== a.opportunity.targetQuery || (await drafted(a.opportunity.id))) return null;
  const { title, body_md, meta, grounded_fact, claim_check, rule_failures, hard_rules_passed } = bought.page.draft;
  const store = (await import("@/lib/generate/store")).supabaseGenerateStore();
  return store.insertDraft({ site_id: a.siteId, opportunity_id: a.opportunity.id, state: "generating", title, body_md, grounded_fact, attribution: null, scheduled_for: a.publishDate, meta: { ...(meta as object | null), free_page: true }, hard_rules_passed, claim_check, rule_failures });
}
