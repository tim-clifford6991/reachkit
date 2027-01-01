// The one reading of a URL or a written host as its bare host. No imports: browser code reads it without the public-suffix table `parseDomain` loads.

/** Lower case and IDNA-encoded, without `www.`, port or trailing dot; `""` where there is no host. `parseDomain` is this and the public-suffix check. */
export function hostOf(urlOrHost: string): string {
  const raw = urlOrHost.trim();
  if (/^\/(?!\/)/.test(raw)) return "";
  // `mailto:` is a scheme; `example.com:8443` is a host and its port.
  const written = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(raw) ? raw : `http://${raw.replace(/^\/\//, "")}`;
  try {
    return new URL(written).hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  } catch {
    return "";
  }
}

/** A site's own addresses: its domain, first, and the one its home page answers at where that is another. */
export type Own = string | readonly [string, ...string[]];

/** The addresses of a report's site: the one list every reading of own or other goes by. */
export const ownOf = (site: { domain: string; answersAt?: string | null }): Own => (site.answersAt == null ? site.domain : [site.domain, site.answersAt]);

export const addressesOf = (own: Own): readonly string[] => (typeof own === "string" ? [own] : own);
export const domainOf = (own: Own): string => addressesOf(own)[0]!;

/** Whether a URL or host is on one of the site's own addresses, or under one. */
export function withinSite(urlOrHost: string, own: Own): boolean {
  const host = hostOf(urlOrHost);
  return addressesOf(own).map(hostOf).some((mine) => mine !== "" && (host === mine || host.endsWith(`.${mine}`)));
}

/** An address as a browser's bar shows it: the host and the path, without the scheme; one that will not parse, as given. */
export function hostAndPath(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return `${host}${pathname === "/" ? "" : pathname}`;
  } catch {
    return url;
  }
}

/** A page of a site already named: its path, or the host where the path is the root. */
export function pathOrHost(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return pathname === "/" ? host : pathname;
  } catch {
    return url;
  }
}
