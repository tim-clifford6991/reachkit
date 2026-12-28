// Which address a website opens at. A website is stored by its name without `www.`, and some answer only on the one with
// it, or only on `http`.
// The name stored never changes here: two spellings stay one website.
import { sleep } from "@/lib/config/sleep";
import { resolvesInDns } from "@/lib/egress";
import type { FetchOutcome } from "@/lib/egress/types";
import { registrableDomain } from "@/lib/market/rivals/domains";

const WWW = "www.";

/** The same address on `http`, or on `https` where a visitor typed `http`. */
function otherScheme(url: string): string {
  const other = new URL(url);
  other.protocol = other.protocol === "https:" ? "http:" : "https:";
  return other.toString();
}

/** The same address on the website's other name; `null` for a deeper host, whose `www.` is no name of the same site. */
function otherName(url: string): string | null {
  const other = new URL(url);
  const bare = other.hostname.startsWith(WWW) ? other.hostname.slice(WWW.length) : other.hostname;
  if (registrableDomain(bare) !== bare) return null;
  other.hostname = other.hostname === bare ? WWW + bare : bare;
  return other.toString();
}

/** A name whose lookup takes longer than this is taken as one that has no address. */
const LOOKUP_MS = 1_000;
const found = (url: string): Promise<boolean> => Promise.race([resolvesInDns(new URL(url).hostname), sleep(LOOKUP_MS).then(() => false)]);

/** Why nothing of the website was seen at the address asked: no such name, nothing that takes a connection, or a server that
 *  took it and gave no page, as with a certificate that is not the site's. `null` for an answer: a page, a refusal, a slow
 *  site, and a redirect, whatever became of the address it led to. */
async function silence(outcome: FetchOutcome, asked: string): Promise<"no_name" | "closed" | "broken" | null> {
  if (outcome.ok || outcome.url !== new URL(asked).toString()) return null;
  if (outcome.reason === "dns") return "no_name";
  if (outcome.reason === "refused") return outcome.connected === true ? "broken" : "closed";
  // A lookup that never came back and a slow site both end as a timeout.
  return outcome.reason === "timeout" && !(await found(asked)) ? "no_name" : null;
}

/** Whether the name itself was asked for in time; where it was not, the other name is looked up before a read waits on it. */
const lookedUp = (outcome: FetchOutcome): boolean => outcome.ok || outcome.reason !== "timeout";

/** Failures that say nothing of the site, so the first address's stands. */
const SAYS_NOTHING: ReadonlySet<string> = new Set(["dns", "refused", "timeout", "blocked_by_policy"]);
const saysSomething = (outcome: FetchOutcome): boolean => outcome.ok || !SAYS_NOTHING.has(outcome.reason);

export interface Opened<T> {
  outcome: T;
  /** The address asked for where it was not the first that answered. */
  openedAt?: string;
}

/** Reads a website's address, and only where nothing answered there, its other forms: the other name, then `http` for a name
 *  that takes no connection on `https`. A certificate that is not the site's never leads to `http`. Where no form opens, the
 *  first one's failure stands. */
export async function openSite<A = never>(url: string, read: (url: string) => Promise<FetchOutcome | A>): Promise<Opened<FetchOutcome | A>> {
  const first = await read(url);
  if (!isOutcome(first)) return { outcome: first };
  const why = await silence(first, url);
  if (why === null) return { outcome: first };
  const silent = new Map([[url, why]]);

  const other = otherName(url);
  if (other !== null && (lookedUp(first) || (await found(other)))) {
    const outcome = await read(other);
    if (!isOutcome(outcome)) return { outcome: first };
    if (saysSomething(outcome)) return { outcome, openedAt: other };
    const whyOther = await silence(outcome, other);
    if (whyOther === null) return { outcome: first };
    silent.set(other, whyOther);
  }

  if ([...silent.values()].includes("broken")) return { outcome: first };
  for (const [address, reason] of silent) {
    if (reason !== "closed") continue;
    const plain = otherScheme(address);
    const outcome = await read(plain);
    if (!isOutcome(outcome)) break;
    if (saysSomething(outcome)) return { outcome, openedAt: plain };
    if ((await silence(outcome, plain)) === null) break;
  }
  return { outcome: first };
}

const isOutcome = (read: unknown): read is FetchOutcome => typeof read === "object" && read !== null && "ok" in read;

/** Whether a website exists at either of its names. */
export async function websiteResolves(domain: string): Promise<boolean> {
  if (await resolvesInDns(domain)) return true;
  const other = URL.canParse(`https://${domain}/`) ? otherName(`https://${domain}/`) : null;
  return other !== null && resolvesInDns(new URL(other).hostname);
}
