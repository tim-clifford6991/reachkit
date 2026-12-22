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
