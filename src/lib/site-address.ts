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

/** A read that has not answered by then may be waiting on a lookup that never comes back, so both names are looked up. */
const LOOK_AFTER_MS = 2_000;
/** A name whose lookup takes longer than this is taken as one that has no address. */
const LOOKUP_MS = 500;
const found = (url: string): Promise<boolean> => Promise.race([resolvesInDns(new URL(url).hostname), sleep(LOOKUP_MS).then(() => false)]);

const HUNG = Symbol("the name asked has no answer, and the other name has one");
/** `reading`, or `HUNG` where it is still waiting and only the other name is found. The read itself goes on. */
async function readOrHung<T>(reading: Promise<T>, url: string, other: string | null): Promise<T | typeof HUNG> {
  if (other === null) return reading;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hung = new Promise<typeof HUNG>((resolve) => {
    timer = setTimeout(() => void Promise.all([found(url), found(other)]).then(([here, there]) => (!here && there ? resolve(HUNG) : undefined)), LOOK_AFTER_MS);
  });
  try {
    return await Promise.race([reading, hung]);
  } finally {
    clearTimeout(timer);
  }
}

/** Why nothing of the website was seen at the address asked: no such name, nothing that takes a connection, or a server that
 *  took it and gave no page, as with a certificate that is not the site's. `null` for an answer: a page, a refusal, a slow
 *  site, and a redirect, whatever became of the address it led to. */
function silence(outcome: FetchOutcome, asked: string): "no_name" | "closed" | "broken" | null {
  if (outcome.ok || outcome.url !== new URL(asked).toString()) return null;
  if (outcome.reason === "dns") return "no_name";
  if (outcome.reason === "refused") return outcome.connected === true ? "broken" : "closed";
  return null;
}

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
 *  first one's failure stands. How long it may take in all is the reader's: one signal for every form. */
export async function openSite<A = never>(url: string, read: (url: string) => Promise<FetchOutcome | A>): Promise<Opened<FetchOutcome | A>> {
  const other = otherName(url), reading = read(url);
  const first = await readOrHung(reading, url, other);
  if (first === HUNG) {
    const outcome = await read(other!);
    return isOutcome(outcome) && saysSomething(outcome) ? { outcome, openedAt: other! } : { outcome: await reading };
  }
  if (!isOutcome(first)) return { outcome: first };
  const why = silence(first, url);
  if (why === null) return { outcome: first };
  const silent = new Map([[url, why]]);

  if (other !== null) {
    const outcome = await read(other);
    if (!isOutcome(outcome)) return { outcome: first };
    if (saysSomething(outcome)) return { outcome, openedAt: other };
    const whyOther = silence(outcome, other);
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
    if (silence(outcome, plain) === null) break;
  }
  return { outcome: first };
}

const isOutcome = (read: unknown): read is FetchOutcome => typeof read === "object" && read !== null && "ok" in read;

/** The home address a link to a website is written with: where its newest stored read opened, `https` on the name stored
 *  where that answered or nothing is stored. It asks the website nothing, and a store that can't be read changes no link. */
export async function openedHome(domain: string): Promise<string> {
  const home = `https://${domain}/`;
  try {
    const [{ dbAdmin }, { OWN_FETCH_SOURCE }] = await Promise.all([import("@/lib/db"), import("@/lib/measure/own-fetch")]);
    // The ids first: a payload read beside the sort is read for every row of the website, not for the five kept.
    const newest = await dbAdmin().from("fetches").select("id").eq("source", OWN_FETCH_SOURCE).eq("cache_key", home).order("created_at", { ascending: false }).limit(5);
    if (newest.error !== null) throw new Error(newest.error.message);
    const ids = newest.data.map((row) => row.id);
    if (ids.length === 0) return home;
    // Without a limit PostgREST opens each payload twice.
    const { data, error } = await dbAdmin().from("fetches").select("id, url:payload->>url, openedAt:payload->>openedAt").in("id", ids).limit(5);
    if (error !== null) throw new Error(error.message);
    // A refusal holds no `url`: a website down for a day keeps the address it had.
    return ids.map((id) => data.find((row) => row.id === id)).find((row) => row !== undefined && row.url !== null)?.openedAt ?? home;
  } catch (error) {
    console.log(JSON.stringify({ event: "opened_home_unread", because: error instanceof Error ? error.message : String(error) }));
    return home;
  }
}

/** Whether a website exists at either of its names. */
export async function websiteResolves(domain: string): Promise<boolean> {
  if (await resolvesInDns(domain)) return true;
  const other = URL.canParse(`https://${domain}/`) ? otherName(`https://${domain}/`) : null;
  return other !== null && resolvesInDns(new URL(other).hostname);
}
