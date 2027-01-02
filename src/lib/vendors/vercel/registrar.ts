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

/** What a new name costs for one year, or `null` where it is taken, premium, sold by more years, or Vercel could not tell. Buys nothing. */
export async function nameOffer(name: string): Promise<NameOffer | null> {
  const { results } = (await read("/v1/registrar/domains/search", { domains: [name] })) as {
    results: { domain: string; available: boolean; years?: number; price?: number; renewalPrice?: number; premium?: boolean }[];
  };
  const found = results.find((each) => each.domain === name);
  if (found?.available !== true || found.premium !== false || found.years !== 1) return null;
  const usd = Number(found.price), nextUsd = Number(found.renewalPrice);
  return usd > 0 && nextUsd > 0 ? { usd, nextUsd } : null;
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

/** `refused`: Vercel said no, so nothing was bought. `busy`: nothing was either, and it may be asked again. `unclear`: it may have been bought. */
type Ordered = { orderId: string } | "refused" | "busy" | "unclear";

function orderedIn(answer: Awaited<ReturnType<typeof vercelAnswer>>): Ordered {
  if (answer === null) return "unclear";
  if (answer.status === 429) return "busy";
  if (answer.status >= 400 && answer.status < 500) return "refused";
  const orderId = (answer.body as { orderId?: unknown } | null)?.orderId;
  return typeof orderId === "string" ? { orderId } : "unclear";
}

/** Registers the name to `registrant` for a year at exactly the quoted price, never to renew by itself. */
export async function buyYear(name: string, usd: number, registrant: Registrant): Promise<Ordered> {
  const answer = await vercelAnswer("POST", nameUrl(name, "buy"), { years: 1, autoRenew: false, expectedPrice: usd, contactInformation: registrant });
  // Our key or a price that just moved says nothing of the name, so it is not the customer's refusal.
  const ours = answer?.status === 401 || answer?.status === 403 || (answer?.body as { code?: unknown } | null | undefined)?.code === "expected_price_mismatch";
  return ours ? "busy" : orderedIn(answer);
}

/** One more year's price in US dollars, or `null` where Vercel sells none by the single year. Buys nothing. */
export async function renewalQuote(name: string): Promise<number | null> {
  const price = await read(`${nameUrl(name, "price")}?years=1`);
  const usd = Number(price.renewalPrice);
  return price.years === 1 && Number.isFinite(usd) && usd > 0 ? usd : null;
}

/** Renews the name for a year at exactly the quoted price. */
export async function renewYear(name: string, usd: number): Promise<Ordered> {
  return orderedIn(await vercelAnswer("POST", nameUrl(name, "renew"), { years: 1, expectedPrice: usd }));
}

/** Where an order stands, a purchase's or a renewal's. */
export async function orderStands(orderId: string): Promise<"completed" | "failed" | "pending"> {
  const order = (await read(`/v1/registrar/orders/${encodeURIComponent(orderId)}`)) as { status: string; domains?: { status: string }[] };
  if (order.status === "failed" || order.domains?.some((d) => ["failed", "refunded", "refund-failed"].includes(d.status))) return "failed";
  return order.status === "completed" ? "completed" : "pending";
}

/** False where Vercel did not turn it off: from 30 days before expiry a renewal under way locks the setting. */
export async function autoRenewOff(name: string): Promise<boolean> {
  return (await vercelAnswer("PATCH", nameUrl(name, "auto-renew"), { autoRenew: false }))?.status === 204;
}
