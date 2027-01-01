// SPEC §5 *The first week*: the free page a buyer read before paying is the first page of their site, stored and never written again.
import { KNOWN_CONTENT } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import type { FirstPage } from "@/lib/first-page";
import { leadStore } from "@/lib/mail/leads/store";
import { normaliseAddress } from "@/lib/mail/leads/suppress";
import { unmeasured } from "@/lib/measure/measured";
import { slugify } from "@/lib/opportunities/derive/candidate";
import { opportunityStore } from "@/lib/opportunities/store";
import { INTERRUPTED, stopReasonOf, UNSEEN, WEBSITE_LEFT } from "@/lib/publish/record/needs-you";
import { isDomainRemoved } from "@/lib/scan/removal";
import { changeIdle, finishedPage, insertVisit, OWNERS, pageRowFor, TIER, visitOf } from "./store";

/** No scan has it: read with it, a website's row is the one everyone gets. */
const NOBODY = "00000000-0000-4000-8000-000000000000";

/** The finished page a new customer brings, as a visit of their own: the one mailed to their address, of any website where they named none,
 *  else the one made from their website. One made from another person's words is never among them, and a website that has a customer brings none. */
export async function pageOfBuyer(a: { email: string; domain: string | null; siteId?: string }): Promise<{ scanId: string; domain: string } | null> {
  const free = async (domain: string): Promise<boolean> => {
    const { data, error } = await dbAdmin().from("sites").select("id").eq("domain", domain).neq("id", a.siteId ?? NOBODY).limit(1);
    if (error !== null) throw new Error(`free-page.pageOfBuyer: ${error.message}`);
    return data.length === 0 && !(await isDomainRemoved(domain));
  };
  if (a.domain !== null && !(await free(a.domain))) return null;
  const read = await leadStore().leadsForAddress(normaliseAddress(a.email));
  if (!read.ok) throw new Error("free-page.pageOfBuyer: leads unread");
  let own: { scanId: string; domain: string; at: string } | null = null;
  for (const { flow, scan_id: scanId, domain } of read.leads) {
    if (flow !== true || (a.domain ?? domain) !== domain) continue;
    const at = (await finishedPage(scanId))?.writtenAt;
    if (at !== undefined && at > (own?.at ?? "") && (a.domain !== null || (await free(domain)))) own = { scanId, domain, at };
  }
  if (own !== null || a.domain === null) return own;
  const row = await pageRowFor({ id: NOBODY, domain: a.domain });
  // The row is its first visitor's visit, whose link must not become this buyer's.
  return row?.state === "written" ? { scanId: await insertVisit({ domain: a.domain, network: null, ref: null, cameFrom: null }), domain: a.domain } : null;
}

/** The website named at setup brings its page too, where the payment brought none. A failure leaves the site without one, never without its setup. */
export async function adoptPage(siteId: string, domain: string): Promise<void> {
  try {
    if ((await boughtPage(siteId)) !== null) return;
    const { data, error } = await dbAdmin().from("sites").select("users!sites_user_id_fkey(email)").eq("id", siteId).limit(1);
    if (error !== null) throw new Error(error.message);
    const email = data[0]?.users?.email, page = email === undefined ? null : await pageOfBuyer({ email, domain, siteId });
    if (page === null) return;
    const written = await dbAdmin().from("sites").update({ provisioned_from_scan_id: page.scanId }).eq("id", siteId);
    if (written.error !== null) throw new Error(written.error.message);
  } catch (error) {
    console.error(JSON.stringify({ event: "free_page_not_adopted", siteId, detail: String(error) }));
  }
}

/** The free page this site was bought from, or `null`; one whose website was changed at setup is no longer theirs. */
export async function boughtPage(siteId: string): Promise<{ scanId: string; page: FirstPage; unseen: boolean } | null> {
  if (siteId === "") return null;
  const { data, error } = await dbAdmin().from("sites").select("domain, scans!sites_provisioned_from_scan_id_fkey(id, tier, domain)").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`free-page.boughtPage: ${error.message}`);
  const site = data[0], scan = site?.scans;
  if (scan?.tier !== TIER || scan.domain !== site?.domain) return null;
  const row = await pageRowFor(scan), { page, sentence, boughtHere } = row?.record ?? {};
  // Nothing but its own Start shows that the buyer read a page made from typed words.
  return row?.state !== "written" || page === undefined ? null : { scanId: scan.id, page, unseen: sentence !== undefined && boughtHere !== true };
}

/** Whether the site was bought from a free page its buyer read, which then goes live first. One on their own website already does not. */
export async function pageGoesFirst(siteId: string): Promise<boolean> {
  const bought = await boughtPage(siteId);
  return bought !== null && (await pageToCome(siteId, bought)) !== null && !(await onOwnSite(siteId, bought.page));
}

/** Whether the bought page was asked for on the visit it was bought from, or sent to them by the owner, so its buyer has read it. One made for someone else comes on a visit with no lead. */
export async function readBeforeBuying(siteId: string): Promise<boolean> {
  const bought = await boughtPage(siteId);
  if (bought === null || bought.unseen) return false;
  if ((await visitOf(bought.scanId))?.cameFrom === OWNERS) return true;
  const { data, error } = await dbAdmin().from("leads").select("id").eq("scan_id", bought.scanId).limit(1);
  if (error !== null) throw new Error(`free-page.readBeforeBuying: ${error.message}`);
  return data.length > 0;
}

/** Keeps that a page was paid from its own Start. */
export async function markBoughtHere(scanId: string): Promise<void> {
  const visit = await visitOf(scanId), row = visit === null ? null : await pageRowFor(visit);
  if (row?.scanId === scanId && row.record.sentence !== undefined && row.record.boughtHere !== true) await changeIdle(row, { ...row.record, boughtHere: true }, row.state);
}

/** The drafts ever made on the topic. One a dead run left, or a website since come back to, is no draft. */
async function draftsOf(opportunityId: string): Promise<{ state: string }[]> {
  const { data, error } = await dbAdmin().from("drafts").select("state, transitions").eq("opportunity_id", opportunityId);
  if (error !== null) throw new Error(`free-page.draftsOf: ${error.message}`);
  return data.filter((row) => stopReasonOf(row.transitions) !== INTERRUPTED && !JSON.stringify(row.transitions).includes(`"${WEBSITE_LEFT}"`));
}

/** A page the customer stopped is not brought back. */
const drafted = async (opportunityId: string): Promise<boolean> => (await draftsOf(opportunityId)).length > 0;

/** The question's topic: the done one first, since a later pass may open another beside it. */
async function topicOf(siteId: string, question: string): Promise<{ id: string; status: string; stopped: boolean } | null> {
  const { data, error } = await dbAdmin().from("opportunities").select("id, status, stopped").eq("site_id", siteId).eq("target_query", question).eq("family", "write");
  if (error !== null) throw new Error(`free-page.topicOf: ${error.message}`);
  return data.find((row) => row.status === "done") ?? data[0] ?? null;
}

/** Whether the customer put the page on their own website themselves, as the newest check read it. A page it no longer found, or one of ours, is none. */
async function onOwnSite(siteId: string, page: FirstPage): Promise<boolean> {
  const [{ readSiteProfile }, { readDomainText, readMeasuredText }, { addressKey }, { shareIn }, { renderOf }, { siteDomainOf }] = await Promise.all([import("@/lib/site-profile/store"), import("@/lib/measure/text"), import("@/lib/known-content/ours"), import("@/lib/generate/rules/similarity"), import("@/lib/generate/rules/text"), import("@/lib/known-content/store")]);
  const domain = await siteDomainOf(siteId), served = new Set((domain === null ? null : await readSiteProfile(domain))?.inventory.map((row) => addressKey(row.url)));
  if (domain === null || served.size === 0) return false;
  // Before its first check a site has no read of its own; a free scan of the website may.
  const own = await readMeasuredText({ siteId, newest: true, customerOnly: true }), reads = own.length > 0 ? own : await readDomainText(domain, { customerOnly: true });
  // Oldest first, so an address keeps its newest read, as served and as a browser draws it.
  const newest = new Map(reads.map((read) => [`${read.rendered === true} ${addressKey(read.url)}`, read]));
  // Their page carries ours only where its text is there: a title alike is no evidence.
  const ours = renderOf(page.draft.body_md ?? "");
  return [...newest.values()].some((read) => served.has(addressKey(read.url)) && shareIn(ours, read.text) >= KNOWN_CONTENT.CARRIED_MIN);
}

/** The bought page where it is live on the customer's own website, so theirs here began with the next one; else `null`. */
export async function pageOnOwnSite(siteId: string): Promise<{ topicId: string; page: FirstPage } | null> {
  const bought = await boughtPage(siteId), topic = bought === null ? null : await topicOf(siteId, bought.page.question);
  return bought !== null && topic?.status === "done" ? { topicId: topic.id, page: bought.page } : null;
}

/** Settled before the first week is planned. Where the page is not on their website nothing is written: its day decides. */
export async function settleOnOwnSite(siteId: string, now: Date): Promise<void> {
  const bought = await boughtPage(siteId);
  if (bought !== null && (await onOwnSite(siteId, bought.page))) await owedTopic(siteId, now);
}

/** The stored page still owed as the site's first, as the topic it answers; `null` once it was drafted or is live on their website, or where there is none.
 *  One its buyer may never have read is laid aside for them, undated, and the day goes to the next topic. */
export async function owedTopic(siteId: string, now: Date): Promise<string | null> {
  const bought = await boughtPage(siteId);
  if (bought === null) return null;
  const { page, scanId, unseen } = bought;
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
  } else if (topic.status !== "open") return null;
  if (await onOwnSite(siteId, page)) {
    await opportunityStore().markDone(topic.id);
    return null;
  }
  if (!unseen) return topic.id;
  const [{ transition }, { queueForDraft }] = await Promise.all([import("@/lib/publish/machine"), import("@/lib/opportunities")]);
  const draftId = await insertStored(siteId, topic.id, page, null);
  await transition(draftId, "needs_attention", { kind: "system", job: "draft/generate" }, { at: now, reason: UNSEEN });
  await queueForDraft(topic.id);
  return null;
}

async function insertStored(siteId: string, opportunityId: string, page: FirstPage, day: string | null): Promise<string> {
  const { title, body_md, meta, grounded_fact, claim_check, rule_failures, hard_rules_passed } = page.draft;
  const store = (await import("@/lib/generate/store")).supabaseGenerateStore();
  return store.insertDraft({ site_id: siteId, opportunity_id: opportunityId, state: "generating", title, body_md, grounded_fact, attribution: null, scheduled_for: day, meta: { ...(meta as object | null), free_page: true }, hard_rules_passed, claim_check, rule_failures });
}

/** The stored page as the date's draft, at no cost, or `null` where this topic is not it. */
export async function draftOwed(a: { siteId: string; opportunity: { id: string; targetQuery: string | null }; publishDate: string }): Promise<string | null> {
  const bought = await boughtPage(a.siteId);
  if (bought === null || bought.unseen || bought.page.question !== a.opportunity.targetQuery || (await drafted(a.opportunity.id))) return null;
  return insertStored(a.siteId, a.opportunity.id, bought.page, a.publishDate);
}

const WAITING: readonly string[] = ["generating", "in_review", "approved"];

/** The bought page before the website is connected, or `null` where its customer stopped it or it is on their website.
 *  `first` once it has its draft, which it gets only after their website was checked for it: until then nobody knows that it goes live first. */
export async function pageToCome(siteId: string, bought: { page: FirstPage; unseen: boolean } | null): Promise<{ title: string; first: boolean } | null> {
  if (bought === null || bought.unseen) return null;
  const topic = await topicOf(siteId, bought.page.question), drafts = topic === null ? [] : await draftsOf(topic.id);
  const ended = topic !== null && (topic.stopped || topic.status === "done" || drafts.some((draft) => !WAITING.includes(draft.state)));
  return ended ? null : { title: bought.page.title, first: drafts.length > 0 };
}

/** The bought page while it waits to go live, as its buyer's link says it: `at` once the website is connected. `null` where nothing certain can be said, its customer stopped it or it is on their website. */
export async function waitingPage(siteId: string, now: Date): Promise<{ title: string; at: Date | null } | null> {
  const bought = await boughtPage(siteId);
  if (bought === null || bought.unseen) return null;
  const [{ firstWaiting }, { hostedHostFor }] = await Promise.all([import("@/lib/publish/publishable/first"), import("@/lib/publish/destinations/hosted/hostname")]);
  const first = await firstWaiting(siteId, now);
  if (first !== null) return { title: first.title, at: first.at };
  const [host, page] = await Promise.all([hostedHostFor(siteId), pageToCome(siteId, bought)]);
  return host?.state === "live" || page === null ? null : { title: page.title, at: null };
}
