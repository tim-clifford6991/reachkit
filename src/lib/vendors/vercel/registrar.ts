// SPEC §3 — Vercel as the registrar of our customers' names: the one seam that reads, quotes and renews them.
// https://vercel.com/docs/domains/registrar-api. Only `renewYear` spends, on the team's card.
import { vercelAnswer } from "./domains";

export interface TeamName {
  readonly name: string;
  /** `null` for a name not bought through Vercel. */
  readonly expiresAt: Date | null;
  readonly autoRenews: boolean;
}

const PAGE = 100;
const nameUrl = (name: string, what: string): string => `/v1/registrar/domains/${encodeURIComponent(name)}/${what}`;

async function read(path: string): Promise<Record<string, unknown>> {
  const answer = await vercelAnswer("GET", path);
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
  const order = (await read(`/v1/registrar/orders/${encodeURIComponent(orderId)}`)) as { status: string; domains?: { status: string }[] };
  if (order.status === "failed" || order.domains?.some((d) => ["failed", "refunded", "refund-failed"].includes(d.status))) return "failed";
  return order.status === "completed" ? "completed" : "pending";
}

/** False where Vercel did not turn it off: from 30 days before expiry a renewal under way locks the setting. */
export async function autoRenewOff(name: string): Promise<boolean> {
  return (await vercelAnswer("PATCH", nameUrl(name, "auto-renew"), { autoRenew: false }))?.status === 204;
}
