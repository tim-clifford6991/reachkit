// tests/stores.ts — the one `vi.mock` per store: each accessor answers the double a test set, or the real store.
// A setup file, so every suite's modules are loaded through these mocks whatever order it imports them in.
import { vi } from "vitest";
import type { AccountStore } from "../src/lib/account/store";
import type { BillingStore } from "../src/lib/account/billing/store";
import type { ExportStore } from "../src/lib/account/export/store";
import type { IdentityStore } from "../src/lib/account/identity/store";
import type { LifecycleStore } from "../src/lib/account/lifecycle/store";
import type { OfferStore } from "../src/lib/account/offer/store";
import type { GenerateStore } from "../src/lib/generate/store";
import type { LeadStore } from "../src/lib/mail/leads/store";
import type { RetentionStore } from "../src/lib/mail/retention/store";
import type { OpportunityStore } from "../src/lib/opportunities/port";
import type { VerdictStore } from "../src/lib/opportunities/verdicts/store";
import type { IdentityAuth } from "../src/lib/account/identity/auth";
import type { Stripe } from "../src/lib/account/stripe/client";
import type { SiteLocaleStore } from "../src/lib/locale/site-store";
import type { DraftWriter, OfferReader } from "../src/lib/mail/leads/ports";

/** A double's slot and its setter; `null` puts the real store back. */
function slot<T>() {
  const held: { now: T | null; set: (next: T | null) => void } = { now: null, set: (next) => void (held.now = next) };
  return held;
}
const account = slot<AccountStore>();
const billing = slot<BillingStore>();
const exported = slot<ExportStore>();
const identity = slot<IdentityStore>();
const lifecycle = slot<LifecycleStore>();
const offer = slot<OfferStore>();
const generate = slot<GenerateStore>();
const lead = slot<LeadStore>();
const retention = slot<RetentionStore>();
const opportunity = slot<OpportunityStore>();
const verdict = slot<VerdictStore>();
const auth = slot<IdentityAuth>();
const vendor = slot<Stripe>();
const testVendor = slot<Stripe>();
const siteLocale = slot<SiteLocaleStore>();
const offerReader = slot<OfferReader>();
const draftWriter = slot<DraftWriter>();

export const setAccountStore = account.set;
export const setBillingStore = billing.set;
export const setExportStore = exported.set;
export const setIdentityStore = identity.set;
export const setLifecycleStore = lifecycle.set;
export const setOfferStore = offer.set;
export const setGenerateStore = generate.set;
export const setLeadStore = lead.set;
export const setRetentionStore = retention.set;
export const setOpportunityStore = opportunity.set;
export const setVerdictStore = verdict.set;
export const setIdentityAuth = auth.set;
export const setStripe = vendor.set;
/** Stripe's test mode, for the test customer alone. */
export const setTestStripe = testVendor.set;
export const setSiteLocaleStore = siteLocale.set;
export const setOfferReader = offerReader.set;
export const setDraftWriter = draftWriter.set;

vi.mock(import("../src/lib/account/store"), async (original) => {
  const real = await original();
  return { ...real, accountStore: () => account.now ?? real.accountStore() };
});
vi.mock(import("../src/lib/account/billing/store"), async (original) => {
  const real = await original();
  return { ...real, billingStore: () => billing.now ?? real.billingStore() };
});
vi.mock(import("../src/lib/account/export/store"), async (original) => {
  const real = await original();
  return { ...real, exportStore: () => exported.now ?? real.exportStore() };
});
vi.mock(import("../src/lib/account/identity/store"), async (original) => {
  const real = await original();
  return { ...real, identityStore: () => identity.now ?? real.identityStore() };
});
vi.mock(import("../src/lib/account/lifecycle/store"), async (original) => {
  const real = await original();
  return { ...real, lifecycleStore: () => lifecycle.now ?? real.lifecycleStore() };
});
vi.mock(import("../src/lib/account/offer/store"), async (original) => {
  const real = await original();
  return { ...real, offerStore: () => offer.now ?? real.offerStore() };
});
vi.mock(import("../src/lib/mail/leads/store"), async (original) => {
  const real = await original();
  return { ...real, leadStore: () => lead.now ?? real.leadStore() };
});
vi.mock(import("../src/lib/mail/retention/store"), async (original) => {
  const real = await original();
  return { ...real, retentionStore: () => retention.now ?? real.retentionStore() };
});
vi.mock(import("../src/lib/opportunities/verdicts/store"), async (original) => {
  const real = await original();
  return { ...real, verdictStore: () => verdict.now ?? real.verdictStore() };
});
vi.mock(import("../src/lib/account/identity/auth"), async (original) => {
  const real = await original();
  return { ...real, identityAuth: () => auth.now ?? real.identityAuth() };
});
vi.mock(import("../src/lib/account/stripe/client"), async (original) => {
  const real = await original();
  return { ...real, stripe: (mode) => (mode === "test" ? testVendor.now : vendor.now) ?? real.stripe(mode) };
});
vi.mock(import("../src/lib/locale/site-store"), async (original) => {
  const real = await original();
  return { ...real, siteLocaleStore: () => siteLocale.now ?? real.siteLocaleStore() };
});
vi.mock(import("../src/lib/mail/leads/ports"), async (original) => {
  const real = await original();
  return { ...real, readOffer: (scanId) => (offerReader.now ?? real.readOffer)(scanId), writeDraft: (a) => (draftWriter.now ?? real.writeDraft)(a) };
});
// These two also run code of their own over the store, so the double is read through the real module's scope.
vi.mock(import("../src/lib/generate/store"), async (original) => {
  const real = await original();
  const scoped = () => real.storeScope.getStore() ?? generate.now;
  return { ...real, generateStore: () => { const at = scoped(); return at === null ? real.generateStore() : real.storeScope.run(at, real.generateStore); } };
});
vi.mock(import("../src/lib/opportunities/store"), async (original) => {
  const real = await original();
  const within = <T>(read: () => T): T => { const at = real.storeScope.getStore() ?? opportunity.now; return at === null ? read() : real.storeScope.run(at, read); };
  return { ...real, opportunityStore: () => within(real.opportunityStore), opportunityById: (id) => within(() => real.opportunityById(id)) };
});
