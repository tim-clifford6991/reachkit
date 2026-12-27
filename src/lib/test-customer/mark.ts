// The one place that says "this is the test customer": its address, which `.test` keeps out of any registry (RFC 6761),
// so no customer can hold one, and which the owner's Start draws at random, so no visitor can guess it.
// Pure, with no import, so the middleware and every seam can ask it.

const MARK = /^(?:[a-z0-9-]+\.)?rk-[0-9a-f]{16}\.test$/;

/** The same for a query, whose pattern matches only a whole domain. */
export const MARK_LIKE = "rk-%.test";

/** Whether a domain, or a host under it, is the test customer's. */
export function isTestCustomer(domain: string | null | undefined): boolean {
  return typeof domain === "string" && MARK.test(domain);
}

/** Whether a site may move from one address to another: never into the mark, and never out of it. */
export function mayMoveTo(from: string | null, to: string): boolean {
  return from === to || (!isTestCustomer(from) && !isTestCustomer(to));
}

export function newTestDomain(): string {
  return `rk-${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}.test`;
}

/** Where its pages answer: a path on the app's own host, since nothing serves `.test`. */
export const TEST_PAGE_SEGMENT = "test-page";

export function testPagePath(host: string, slug: string): string {
  return `/${TEST_PAGE_SEGMENT}/${host}/${slug}`;
}

/** The hosted route a test address is answered by, or `null` for any other path: a page by its slug, else the files a page loads. */
export function testPageTarget(pathname: string, hour: string): string | null {
  const [, segment, host, ...rest] = pathname.split("/");
  if (segment !== TEST_PAGE_SEGMENT || !isTestCustomer(host)) return null;
  const path = rest.join("/");
  if (/^[^/.]+$/.test(path)) return `/hosted-live/${host}/${hour}/${path}`;
  return path === "style.css" || /^font\/[^/]+$/.test(path) ? `/hosted-page/${path}` : null;
}
