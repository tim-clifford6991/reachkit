// What a connected Google account holds, as the one list its owner chooses from: which entries fit their website, which cannot be
// chosen and why, and the one already selected.
import { hostOf, withinSite } from "@/lib/host";
import type { ProfileName } from "@/lib/vendors/gbp";
import type { GscProperty } from "@/lib/vendors/gsc";

/** Why an entry cannot be chosen: another website's, a part of this one, or one Google shows this account no figures of. */
export type NotOurs = "other" | "part" | "unverified";
export interface Entry {
  id: string;
  name: string;
  why?: NotOurs;
}
export interface Entries {
  list: readonly Entry[];
  /** The one entry that fits the website best; `null` where none does, or two do equally. */
  best: string | null;
  /** Two fit equally: the website with and without www. */
  tied: boolean;
}

const WHOLE = "sc-domain:";

/** A property as Search Console itself writes it: a whole domain bare, an address in full. */
export const propertyName = (id: string): string => (id.startsWith(WHOLE) ? id.slice(WHOLE.length) : id);

function notOurs({ siteUrl, verified }: GscProperty, site: string): NotOurs | undefined {
  const whole = siteUrl.startsWith(WHOLE), host = hostOf(propertyName(siteUrl));
  const covers = site !== "" && host !== "" && (site === host || (whole && site.endsWith(`.${host}`)));
  if (!covers) return "other";
  if (!whole && !/^https?:\/\/[^/]+\/?$/i.test(siteUrl)) return "part";
  return verified ? undefined : "unverified";
}

/** The narrowest whole domain first, then an https address, then an http one. */
const rank = (id: string): number => (id.startsWith(WHOLE) ? id.length : /^https:/i.test(id) ? 0 : -1);

/** The properties, those that are this website first. */
export function propertyEntries(domain: string, held: readonly GscProperty[]): Entries {
  const all = held.map((property): Entry => {
    const why = notOurs(property, hostOf(domain));
    return { id: property.siteUrl, name: propertyName(property.siteUrl), ...(why === undefined ? {} : { why }) };
  });
  const ours = all.filter((entry) => entry.why === undefined).sort((x, y) => rank(y.id) - rank(x.id)), [first, second] = ours;
  // With and without www are the same website to us and not to Google, so neither is taken for the founder.
  const tied = first !== undefined && second !== undefined && rank(first.id) === rank(second.id);
  return { list: [...ours, ...all.filter((entry) => entry.why !== undefined)], best: first === undefined || tied ? null : first.id, tied };
}

/** The profiles, those that show this website first. Any can be chosen: a profile need not show a website. */
export function profileEntries(domain: string, held: readonly ProfileName[]): Entries {
  const shows = held.filter((profile) => profile.website !== null && withinSite(profile.website, domain));
  const list = [...shows, ...held.filter((profile) => !shows.includes(profile))].map(({ id, name, town }) => ({ id, name: [name, town].filter((part) => part !== "").join(", ") || id }));
  return { list, best: shows.length === 1 ? shows[0]!.id : null, tied: false };
}
