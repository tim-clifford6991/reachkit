// SPEC §3 — Vercel as the registrar of our customers' names: the one seam that prices, buys, reads and renews them.
// https://vercel.com/docs/domains/registrar-api. Only `buyYear` and `renewYear` spend, on the team's card.
import { vercelAnswer } from "./domains";

export interface TeamName {
  readonly name: string;
  /** `null` for a name not bought through Vercel. */
  readonly expiresAt: Date | null;
  readonly autoRenews: boolean;
}

const PAGE = 100;
const nameUrl = (name: string, what: string): string => `/v1/registrar/domains/${encodeURIComponent(name)}/${what}`;

const orderUrl = (orderId: string): string => `/v1/registrar/orders/${encodeURIComponent(orderId)}`;

async function read(path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const answer = await vercelAnswer(body === undefined ? "GET" : "POST", path, body);
  if (answer?.status !== 200 || typeof answer.body !== "object" || answer.body === null) throw new Error(`vercel registrar: read answered ${answer?.status ?? "nothing"}`);
  return answer.body as Record<string, unknown>;
}

/** Every name the team holds. Throws where a page of them could not be read, so a missing name is never a failed read. */
export async function teamNames(): Promise<TeamName[]> {
  const names: TeamName[] = [];
  let until: number | null = null;
  do {
    const page = (await read(`/v5/domains?limit=${PAGE}${until === null ? "" : `&until=${until}`}`)) as {
      domains: { name: string; expiresAt: number | null; renew?: boolean }[];
      pagination?: { next: number | null };
    };
    names.push(...page.domains.map((d) => ({ name: d.name, expiresAt: d.expiresAt === null ? null : new Date(d.expiresAt), autoRenews: d.renew === true })));
    until = page.pagination?.next ?? null;
  } while (until !== null);
  return names;
}

/** A name's first year and a later one, in US dollars. */
export interface NameOffer {
  readonly usd: number;
  readonly nextUsd: number;
}

type Offered = NameOffer | "taken" | "dear";

/** Each name's price for one year, in one search. `taken` is also Vercel's answer where it could not tell; `dear` is a premium name, or one not sold by the single year. Buys nothing. */
export async function nameOffers(names: readonly string[]): Promise<ReadonlyMap<string, Offered>> {
  const { results } = (await read("/v1/registrar/domains/search", { domains: names })) as {
    results: { domain: string; available: boolean; years?: number; price?: number; renewalPrice?: number; premium?: boolean }[];
  };
  return new Map(
    results.map((found): [string, Offered] => {
      if (found.available !== true) return [found.domain, "taken"];
      const usd = Number(found.price), nextUsd = Number(found.renewalPrice);
      return [found.domain, found.premium === false && found.years === 1 && usd > 0 && nextUsd > 0 ? { usd, nextUsd } : "dear"];
    })
  );
}

/** What a new name costs for one year, or `null` where it cannot be had. */
export async function nameOffer(name: string): Promise<NameOffer | null> {
  const offer = (await nameOffers([name])).get(name);
  return typeof offer === "object" ? offer : null;
}

/** Whether the name's ending wants more than `Registrant` holds: Vercel lists an ending's own fields, and none for most. */
export async function endingAsksMore(name: string): Promise<boolean> {
  return Object.keys(await read(nameUrl(name, "contact-info/schema"))).length > 0;
}

/** Who a name is registered to, in Vercel's own fields; `phone` is E.164 and `country` two letters. */
export interface Registrant {
  readonly firstName: string;
  readonly lastName: string;
  readonly companyName?: string;
  readonly email: string;
  readonly phone: string;
  readonly address1: string;
  readonly address2?: string;
  readonly city: string;
  readonly state: string;
  readonly zip: string;
  readonly country: string;
}

/** Why a purchase bought nothing. `no`: the name itself cannot be had. `held`: our card, account or request, or `contact.<field>`, one of its owner's details; never a value. */
export type NotBought = { readonly no: "taken" | "refused" } | { readonly held: string };

/** The documented codes that are about the name: the purchase's own, then a failed order's. Any other says nothing of it. */
const NAME_CODES: Readonly<Record<string, "taken" | "refused">> = Object.freeze({
  domain_not_available: "taken",
  domain_too_short: "refused",
  tld_not_supported: "refused",
  emoji_tld_not_supported: "refused",
  additional_contact_info_required: "refused",
  "unavailable-legal": "refused",
  "claims-required": "refused",
  "claims-notice-required": "refused",
});

const notBought = (code: unknown, otherwise: string): NotBought => {
  const said = typeof code === "string" && /^[\w-]{1,40}$/.test(code) ? code : otherwise, no = NAME_CODES[said];
  return no === undefined ? { held: said } : { no };
};

const contact = (field: unknown): NotBought => ({ held: `contact.${typeof field === "string" && /^\w{1,20}$/.test(field) ? field : "unknown"}` });

/** Registers the name to `registrant` for a year at exactly the quoted price, never to renew by itself. `unclear`: it may have been bought. */
export async function buyYear(name: string, usd: number, registrant: Registrant): Promise<{ orderId: string } | NotBought | "unclear"> {
  const answer = await vercelAnswer("POST", nameUrl(name, "buy"), { years: 1, autoRenew: false, expectedPrice: usd, contactInformation: registrant });
  // A time-out or a conflict may hide a purchase, so neither is a refusal.
  if (answer === null || answer.status < 400 || answer.status >= 500 || answer.status === 408 || answer.status === 409) {
    const orderId = (answer?.body as { orderId?: unknown } | null | undefined)?.orderId;
    return typeof orderId === "string" ? { orderId } : "unclear";
  }
  const body = answer.body as { code?: unknown; issues?: { path?: unknown[] }[] } | null;
  const path = body?.issues?.map((issue) => issue.path ?? []).find((each) => each.includes("contactInformation"));
  return path === undefined ? notBought(body?.code, `http_${answer.status}`) : contact(path[path.indexOf("contactInformation") + 1]);
}

/** Where a purchase's order stands. A failed one whose money did not come back to us stays `pending`: asked again, it would be paid twice. */
export async function purchaseStands(orderId: string): Promise<"completed" | "pending" | NotBought> {
  type Failure = { code?: unknown; details?: { invalidField?: unknown } };
  const order = (await read(orderUrl(orderId))) as { status: string; error?: Failure; domains?: { status: string; error?: Failure }[] };
  const [domain] = order.domains ?? [];
  if (domain?.status === "refund-failed") return "pending";
  if (order.status !== "failed" && domain?.status !== "failed" && domain?.status !== "refunded") return order.status === "completed" ? "completed" : "pending";
  const error = domain?.error ?? order.error;
  return error?.code === "invalid-contact" ? contact(error.details?.invalidField) : notBought(error?.code, "order_failed");
}

/** Whether whoever holds the registrant's email address confirmed it to the registrar: `soon` in the first half hour, when Vercel
 *  cannot tell yet; else the address it wrote to and the last day. Vercel's interface can neither send that mail again nor change the address. */
export async function contactVerification(name: string): Promise<"confirmed" | "soon" | { readonly email: string; readonly by: Date }> {
  const answer = await vercelAnswer("GET", nameUrl(name, "contact-verification")), body = answer?.body as { code?: unknown; verified?: unknown; email?: unknown; verifyBy?: unknown } | null | undefined;
  if (answer?.status === 400 && body?.code === "bought_too_recently") return "soon";
  if (answer?.status === 200 && body?.verified === true) return "confirmed";
  const by = new Date(typeof body?.verifyBy === "string" ? body.verifyBy : NaN);
  if (answer?.status !== 200 || body?.verified !== false || typeof body.email !== "string" || Number.isNaN(by.getTime())) throw new Error(`vercel registrar: confirmation answered ${answer?.status ?? "nothing"}`);
  return { email: body.email, by };
}

/** One more year's price in US dollars, or `null` where Vercel sells none by the single year. Buys nothing. */
export async function renewalQuote(name: string): Promise<number | null> {
  const price = await read(`${nameUrl(name, "price")}?years=1`);
  const usd = Number(price.renewalPrice);
  return price.years === 1 && Number.isFinite(usd) && usd > 0 ? usd : null;
}

/** Renews the name for a year at exactly the quoted price. `refused`: Vercel said no, so nothing was bought. `busy`:
 *  too many requests, so nothing was either and it may be asked again. `unclear`: it may have been bought. */
export async function renewYear(name: string, usd: number): Promise<{ orderId: string } | "refused" | "busy" | "unclear"> {
  const answer = await vercelAnswer("POST", nameUrl(name, "renew"), { years: 1, expectedPrice: usd });
  if (answer === null) return "unclear";
  if (answer.status === 429) return "busy";
  if (answer.status >= 400 && answer.status < 500) return "refused";
  const orderId = (answer.body as { orderId?: unknown } | null)?.orderId;
  return typeof orderId === "string" ? { orderId } : "unclear";
}

/** Where a renewal's order stands. */
export async function renewalOrder(orderId: string): Promise<"completed" | "failed" | "pending"> {
  const order = (await read(orderUrl(orderId))) as { status: string; domains?: { status: string }[] };
  if (order.status === "failed" || order.domains?.some((d) => ["failed", "refunded", "refund-failed"].includes(d.status))) return "failed";
  return order.status === "completed" ? "completed" : "pending";
}

/** False where Vercel did not turn it off: from 30 days before expiry a renewal under way locks the setting. */
export async function autoRenewOff(name: string): Promise<boolean> {
  return (await vercelAnswer("PATCH", nameUrl(name, "auto-renew"), { autoRenew: false }))?.status === 204;
}
