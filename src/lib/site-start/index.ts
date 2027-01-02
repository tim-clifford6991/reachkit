// SPEC §3 — a website started before its payment: who starts it, the names they can have, and the one checkout that sells both.
// `site_starts` holds the person; the name they chose is the `name_orders` row of the same id, which their payment moves to `paid`.
import { createCheckoutSession } from "@/lib/account/checkout/session";
import type { SoldName } from "@/lib/account/checkout/origin";
import { priceCentsAt } from "@/lib/account/offer/launch";
import { accountStore } from "@/lib/account/store";
import { stripe } from "@/lib/account/stripe/client";
import { env } from "@/lib/config/env";
import { SITE_START } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { takeLimits } from "@/lib/limits";
import { localeOf, type Locale } from "@/lib/locale/locales";
import { sendEmail } from "@/lib/mail/send";
import { buildSiteBack, buildSiteHave } from "@/lib/mail/templates/account";
import { normaliseAddress } from "@/lib/mail/leads/suppress";
import { noteUnsent } from "@/lib/mail/unsent";
import { readHomepage } from "@/lib/market/homepage-store";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { nameOffers } from "@/lib/vendors/vercel/registrar";
import { isSellable, namesFor, typedNames } from "./names";
import { startsOpen } from "./switch";

export interface SiteStart {
  readonly id: string;
  readonly email: string;
  readonly business: string;
  readonly locale: Locale;
  readonly place: string | null;
  readonly paid: boolean;
  readonly checkoutId: string | null;
  /** We opened it, for a business on a call. */
  readonly ours: boolean;
  /** The name their last checkout was for. */
  readonly chosen: string | null;
}

/** A name somebody can have, in whole euros: its first year, then each later one at today's price. */
export interface NameChoice {
  readonly name: string;
  readonly first: number;
  readonly later: number;
}

const BATCH = 200;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The one address of a start, which its mail carries. Whoever holds it sees the names and never the email address. */
export const startPath = (id: string): string => `/website-setup/${id}`;

function held<T>(what: string, { data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error !== null || data === null) throw new Error(`site-start.${what}: ${error?.message ?? "no answer"}`);
  return data;
}

/** `null` for a link that leads nowhere: never issued, deleted, or past its days unpaid. */
export async function readStart(id: string, now: Date): Promise<SiteStart | null> {
  if (!ID.test(id)) return null;
  const [row] = held("read", await dbAdmin().from("site_starts").select("id, user_id, email, business, country, language, place, checkout_id, ours, created_at").eq("id", id).limit(1));
  const locale = localeOf(row?.country, row?.language);
  if (row === undefined || locale === null || (row.user_id === null && Date.parse(row.created_at) < now.getTime() - SITE_START.keepDays * DAY_MS)) return null;
  const [order] = held("chosen", await dbAdmin().from("name_orders").select("name").eq("id", id).limit(1));
  return { id, email: row.email, business: row.business, locale, place: row.place, paid: row.user_id !== null, checkoutId: row.checkout_id, ours: row.ours, chosen: order?.name ?? null };
}

/** What a customer with no website gave before they paid; `null` for an account opened another way. */
export async function paidStart(userId: string): Promise<SiteStart | null> {
  const [row] = held("paid", await dbAdmin().from("site_starts").select("id").eq("user_id", userId).order("created_at", { ascending: false }).limit(1));
  return row === undefined ? null : readStart(row.id, new Date());
}

export type SiteRefusal = "unavailable" | "deleted" | "already_paying" | "has_website" | "has_name";

/** Why this address can be sold no website now. A payment on a deleted account, or beside a running plan, would be cancelled as soon as it was made. */
export async function siteRefusal(email: string): Promise<SiteRefusal | null> {
  const found = await accountStore().accountByEmail(email);
  if (!found.ok) return "unavailable";
  if (found.account === null) return null;
  const { billingStore, hasEnded, nameOf } = await import("@/lib/account/billing");
  const [account, site] = await Promise.all([billingStore().account(found.account.id), accountStore().siteForAccount(found.account.id)]);
  if (!account.ok || account.account === null || !site.ok) return "unavailable";
  if (account.account.deleted_at !== null) return "deleted";
  if (!hasEnded(account.account, new Date())) return "already_paying";
  if (site.siteId !== null && site.domain !== null && (await readHomepage(site.siteId)) === null) return "has_website";
  return (await nameOf(found.account.id)) === null ? null : "has_name";
}

export async function openStart(a: { email: string; business: string; locale: Locale; place: string | null; ours?: boolean }): Promise<string> {
  const { email, business, place, locale } = a;
  const row = { email: normaliseAddress(email), business, place, country: locale.country, language: locale.language, ours: a.ours === true };
  return held("open", await dbAdmin().from("site_starts").insert(row).select("id"))[0]!.id;
}

/** The one mail of a start: its link, or, for an address that has an account, the way to sign in. The screen says nothing of which. */
export async function mailStart(a: { id: string; email: string }): Promise<void> {
  // Counted from the starts themselves: a limit's own counts are kept for a day.
  const lately = held("mails", await dbAdmin().from("site_starts").select("id").eq("email", a.email).eq("ours", false).limit(SITE_START.mails + 1));
  if (lately.length > SITE_START.mails || !(await takeLimits("site_start_mail", {}, false))) return;
  const why = await siteRefusal(a.email), event = `site-start/${a.id}`;
  const mail = why === "already_paying" || why === "has_website" || why === "has_name" ? buildSiteHave() : buildSiteBack({ path: startPath(a.id) });
  const sent = await sendEmail({ kind: "account", to: a.email, event, ...mail });
  if (!sent.sent) await noteUnsent(event, sent.reason);
}

type Looked = NameChoice | "taken" | "dear";
type Priced = { readonly said: Looked; readonly usd: number; readonly nextUsd: number };

/** The screen says to come back in an hour. */
export class SearchesUsed extends Error {}

/** What each exact name costs, in one search that buys nothing. One somebody else has paid for is taken, though the registry has not heard of it yet. */
async function look(names: readonly string[], start: Pick<SiteStart, "ours" | "paid">): Promise<ReadonlyMap<string, Priced>> {
  if (!start.ours && !start.paid && !(await takeLimits("name_search_all", {}))) throw new SearchesUsed("site-start.look: the hour's searches are used");
  const [{ nameYearEuros }, offers, paid] = await Promise.all([
    import("@/lib/account/billing"),
    nameOffers(names),
    dbAdmin().from("name_orders").select("name").in("name", [...names]).in("state", ["paid", "details", "ordered", "registered"]),
  ]);
  const gone = new Set(held("look", paid).map(({ name }) => name));
  return new Map(
    names.map((name): [string, Priced] => {
      const offer = gone.has(name) ? "taken" : (offers.get(name) ?? "taken");
      if (typeof offer === "string") return [name, { said: offer, usd: 0, nextUsd: 0 }];
      const first = nameYearEuros(offer.usd), later = nameYearEuros(offer.nextUsd);
      return [name, { said: first === null || later === null ? "dear" : { name, first, later }, ...offer }];
    })
  );
}

const can = (looked: Looked): looked is NameChoice => typeof looked === "object";

const steadyFirst = (names: readonly NameChoice[]): readonly NameChoice[] => {
  const steady = (each: NameChoice): number => (each.first === each.later ? 0 : 1);
  return [...names].sort((a, b) => steady(a) - steady(b));
};

/** The names to choose from, the ones with one steady price first. `back`: whether the name of an earlier checkout can still be had. */
export async function namesOf(start: SiteStart): Promise<{ names: readonly NameChoice[]; back: "free" | "taken" | null }> {
  const made = namesFor({ business: start.business, place: start.place, language: start.locale.language });
  const all = [...new Set([...(start.chosen === null ? [] : [start.chosen]), ...made])];
  if (all.length === 0) return { names: [], back: null };
  const looked = await look(all, start), free = [...looked.values()].map(({ said }) => said).filter(can);
  const kept = free.filter(({ name }) => name === start.chosen), others = free.filter(({ name }) => name !== start.chosen);
  return {
    names: [...kept, ...steadyFirst(others).slice(0, SITE_START.names)],
    back: start.chosen === null ? null : kept.length > 0 ? "free" : "taken",
  };
}

/** Names to have instead of one that could not be bought, none dearer in its first year than `most`. */
export async function namesInstead(a: { start: SiteStart; lost: string; most: number }): Promise<readonly NameChoice[]> {
  const made = namesFor({ business: a.start.business, place: a.start.place, language: a.start.locale.language }).filter((name) => name !== a.lost);
  if (made.length === 0) return [];
  const free = [...(await look(made, a.start)).values()].map(({ said }) => said).filter(can);
  return steadyFirst(free.filter(({ first }) => first <= a.most)).slice(0, SITE_START.names);
}

/** Takes that name at the prices the screen showed; false where it cannot be had at them, or the choice was made already. */
export async function takeInstead(userId: string, shown: NameChoice, now: Date): Promise<boolean> {
  const { anotherName, nameStands } = await import("@/lib/account/billing");
  if (!isSellable(shown.name) || (await nameStands(userId))?.at !== "lost") return false;
  const said = (await look([shown.name], { ours: false, paid: true })).get(shown.name)!.said;
  if (!can(said) || said.first > shown.first || said.later > shown.later) return false;
  return (await anotherName(userId, shown.name, now)) === "asked";
}

export type Checked = { readonly free: readonly NameChoice[] } | { readonly no: "taken" | "dear"; readonly name: string } | { readonly ending: string } | "letters" | "gone";

/** Whether this start may go on: with starts closed, one we opened does. */
export const goesOn = async (start: SiteStart): Promise<boolean> => start.ours || (await startsOpen());

/** A name of the customer's own. `gone`: this start can choose none now, and its screen says why when it is read again. */
export async function checkTyped(id: string, typed: string, now: Date): Promise<Checked> {
  const start = await readStart(id, now);
  if (start === null || start.paid || !(await goesOn(start))) return "gone";
  const read = typedNames(typed);
  if (read === "letters" || "ending" in read) return read;
  const said = [...(await look(read.names, start)).values()].map((each) => each.said), free = said.filter(can);
  return free.length > 0 ? { free } : { no: said[0] === "dear" ? "dear" : "taken", name: read.names[0]! };
}

/** `price` and `pages`, in cents: the name or the pages cost more than the screen said, so they see the new price before they go on. */
export type Went = { readonly url: string } | { readonly price: NameChoice } | { readonly pages: number } | { readonly no: "ended" | "paid" | "closed" | "account" | "checkout" | "busy" | "unread" | "none" | "taken" | "dear" };

/** Asks the prices again, then opens the one checkout of this start; any before it is closed first. */
export async function payFor(a: { id: string; shown: NameChoice; pagesCents: number }, now: Date): Promise<Went> {
  const start = await readStart(a.id, now);
  if (start === null) return { no: "ended" };
  if (start.paid) return { no: "paid" };
  if (!(await goesOn(start))) return { no: "closed" };
  if (!isSellable(a.shown.name)) return { no: "none" };
  const why = await siteRefusal(start.email);
  if (why !== null) return { no: why === "unavailable" ? "checkout" : "account" };
  const pages = priceCentsAt(now);
  if (pages > a.pagesCents) return { pages };
  const looked = await look([a.shown.name], start).catch((error: unknown) => (error instanceof SearchesUsed ? "busy" : "unread"));
  if (typeof looked === "string") return { no: looked };
  const found = looked.get(a.shown.name)!;
  if (!can(found.said)) return { no: found.said };
  if (found.said.first > a.shown.first || found.said.later > a.shown.later) return { price: found.said };
  const name: SoldName = { start: start.id, ...found.said, usd: found.usd, nextUsd: found.nextUsd };
  if (start.checkoutId !== null && (await closeCheckout(start.checkoutId)) === "paid") return { no: "paid" };

  await (await import("@/lib/account/billing")).nameChosen({ email: start.email, name });
  const opened = await createCheckoutSession({ origin: { kind: "site", email: start.email, name }, returnTo: new URL(startPath(start.id), env.NEXT_PUBLIC_APP_URL).toString() });
  if (!opened.ok) return { no: "checkout" };
  // Two tabs at once each open one: the one stored is the one that can be paid.
  const mine = dbAdmin().from("site_starts").update({ checkout_id: opened.sessionId }).eq("id", start.id);
  const stored = await (start.checkoutId === null ? mine.is("checkout_id", null) : mine.eq("checkout_id", start.checkoutId)).select("id");
  if (stored.error === null && stored.data.length > 0) return { url: opened.url };
  await closeCheckout(opened.sessionId);
  return { no: "checkout" };
}

/** After this nobody can pay on it; `paid` where somebody already has. Throws where Stripe cannot say. */
async function closeCheckout(id: string): Promise<"closed" | "paid"> {
  const { status } = await stripe().checkout.sessions.retrieve(id);
  if (status === "open") await stripe().checkout.sessions.expire(id);
  return status === "complete" ? "paid" : "closed";
}

/** One address pays for one website, so what its other unpaid starts have open is closed. A failure is logged alone: the payment stands. */
async function closeOthers(paid: { start: string; email: string }): Promise<void> {
  const failed = (error: unknown): void => console.error(JSON.stringify({ event: "site_checkout_not_closed", startId: paid.start, detail: String(error) }));
  try {
    const rows = held("others", await dbAdmin().from("site_starts").select("id, checkout_id").is("user_id", null).eq("email", normaliseAddress(paid.email)));
    await Promise.all(rows.flatMap((row) => (row.id === paid.start || row.checkout_id === null ? [] : [closeCheckout(row.checkout_id).catch(failed)])));
  } catch (error) {
    failed(error);
  }
}

/** The payment of a start: it belongs to the account now, and its name is paid. False only where a redelivery should try again. */
export async function startPaid(a: { userId: string; email: string; name: SoldName; invoiceId: string | null }): Promise<boolean> {
  try {
    const { error } = await dbAdmin().from("site_starts").update({ user_id: a.userId }).eq("id", a.name.start).is("user_id", null);
    if (error !== null) throw new Error(error.message);
    const recorded = await (await import("@/lib/account/billing")).namePaid(a);
    await closeOthers({ start: a.name.start, email: a.email });
    return recorded;
  } catch (error) {
    console.error(JSON.stringify({ event: "site_start_not_paid", startId: a.name.start, detail: String(error) }));
    return false;
  }
}

/** One person's unpaid starts. */
export async function unpaidStartsOf(email: string): Promise<readonly string[]> {
  return held("of", await dbAdmin().from("site_starts").select("id").is("user_id", null).eq("email", email)).map(({ id }) => id);
}

/** Every unpaid start past its days. True where more are left. */
export async function forgetStarts(now: Date): Promise<boolean> {
  const before = new Date(now.getTime() - SITE_START.keepDays * DAY_MS).toISOString();
  const ids = held("due", await dbAdmin().from("site_starts").select("id").is("user_id", null).lt("created_at", before).order("created_at").limit(BATCH)).map(({ id }) => id);
  await dropStarts(ids);
  return ids.length === BATCH;
}

/** With the names chosen in them. A payment that lands after this still opens its account and its name: it carries both. */
export async function dropStarts(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const gone of [await dbAdmin().from("name_orders").delete().eq("state", "chosen").in("id", [...ids]), await dbAdmin().from("site_starts").delete().is("user_id", null).in("id", [...ids])]) {
    if (gone.error !== null) throw new Error(`site-start.forget: ${gone.error.message}`);
  }
}
