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

/** Nothing answered at the address asked. A slow site, a refusal and an error page are answers, and so is a redirect,
 *  whatever became of the address it led to. */
const unanswered = (outcome: FetchOutcome, asked: string): boolean =>
  !outcome.ok && (outcome.reason === "dns" || outcome.reason === "refused") && outcome.url === new URL(asked).toString();

/** Failures that say nothing of the other name, so the first one's stands. */
const SAYS_NOTHING: ReadonlySet<string> = new Set(["dns", "refused", "timeout", "blocked_by_policy"]);

export interface Opened<T> {
  outcome: T;
  /** The address asked for where it was the other name that answered. */
  openedAt?: string;
}

/** Reads a website's address, and its other name only where the first did not answer. Where neither did, the first one's failure stands. */
export async function openSite<A = never>(url: string, read: (url: string) => Promise<FetchOutcome | A>): Promise<Opened<FetchOutcome | A>> {
  const outcome = await read(url);
  if (!isOutcome(outcome) || !unanswered(outcome, url)) return { outcome };
  const other = otherName(url);
  if (other === null) return { outcome };
  const second = await read(other);
  const answered = isOutcome(second) && (second.ok || !SAYS_NOTHING.has(second.reason));
  return answered ? { outcome: second, openedAt: other } : { outcome };
}

const isOutcome = (read: unknown): read is FetchOutcome => typeof read === "object" && read !== null && "ok" in read;

/** Whether a website exists at either of its names. */
export async function websiteResolves(domain: string): Promise<boolean> {
  if (await resolvesInDns(domain)) return true;
  const other = URL.canParse(`https://${domain}/`) ? otherName(`https://${domain}/`) : null;
  return other !== null && resolvesInDns(new URL(other).hostname);
}
