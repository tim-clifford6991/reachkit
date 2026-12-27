// Which address a website opens at. A website is stored by its name without `www.`, and some answer only on the one with it.
// The name stored never changes here: two spellings stay one website.
import { resolvesInDns } from "@/lib/egress";
import type { FetchOutcome } from "@/lib/egress/types";
import { registrableDomain } from "@/lib/market/rivals/domains";

const WWW = "www.";

/** The same address on the website's other name; `null` for a deeper host, whose `www.` is no name of the same site. */
function otherName(url: string): string | null {
  const other = new URL(url);
  const bare = other.hostname.startsWith(WWW) ? other.hostname.slice(WWW.length) : other.hostname;
  if (registrableDomain(bare) !== bare) return null;
  other.hostname = other.hostname === bare ? WWW + bare : bare;
  return other.toString();
}

/** Nothing of the site answered at that name. A slow site, a refusal and an error page are answers. */
const unanswered = (outcome: FetchOutcome): boolean => !outcome.ok && (outcome.reason === "dns" || outcome.reason === "refused");

export interface Opened<T> {
  outcome: T;
  /** The address asked for where it was the other name that answered. */
  openedAt?: string;
}

/** Reads a website's address, and its other name only where the first did not answer. Where neither did, the first one's failure stands. */
export async function openSite<A = never>(url: string, read: (url: string) => Promise<FetchOutcome | A>): Promise<Opened<FetchOutcome | A>> {
  const outcome = await read(url);
  if (!isOutcome(outcome) || !unanswered(outcome)) return { outcome };
  const other = otherName(url);
  if (other === null) return { outcome };
  const second = await read(other);
  const answered = isOutcome(second) && !unanswered(second) && (second.ok || (second.reason !== "timeout" && second.reason !== "blocked_by_policy"));
  return answered ? { outcome: second, openedAt: other } : { outcome };
}

const isOutcome = (read: unknown): read is FetchOutcome => typeof read === "object" && read !== null && "ok" in read;

/** Whether a website exists at either of its names. */
export async function websiteResolves(domain: string): Promise<boolean> {
  if (await resolvesInDns(domain)) return true;
  const other = URL.canParse(`https://${domain}/`) ? otherName(`https://${domain}/`) : null;
  return other !== null && resolvesInDns(new URL(other).hostname);
}
