// Which addresses a read of a business's own site never takes facts from.
// The order of the read is the site's own: its home page's links first.
import { derivePurpose } from "../purpose";

/** Path words of a page that belongs to a visitor's session and not to the
 *  business: signing in or up, an account, a basket, a checkout. What such a
 *  page says is the form on it. A site's own words for them in German,
 *  French and Spanish are beside the English ones. */
const ACCOUNT = [
  "login", "log-in", "signin", "sign-in", "signup", "sign-up", "register", "logout", "signout", "sign-out",
  "account", "my-account", "auth", "password", "reset-password", "forgot-password", "wp-login", "wp-admin",
  "cart", "basket", "checkout",
  "anmelden", "registrieren", "konto", "warenkorb", "kasse", "connexion", "panier", "iniciar-sesion", "carrito",
];

/** Path words of a gallery: a listing of other businesses, and the entries
 *  under it (reachkit.app's `/scans`, and each report at `/scan/<domain>`).
 *  What such a page says is about them, never about the business whose site
 *  it is on (§5, 2026-10-04, issue 1249). */
const GALLERY = ["scans", "gallery", "galleries", "showcase", "directory", "listings"];
/** A word that is a gallery only with an entry under it: `/scan` alone may
 *  be the page of a product that scans. */
const GALLERY_ENTRY = ["scan"];

function segmentsOf(url: string): string[] | null {
  try {
    return new URL(url).pathname
      .toLowerCase()
      .split("/")
      .map((segment) => segment.replace(/\.(?:html?|php|aspx?)$/, ""))
      .filter((segment) => segment !== "");
  } catch {
    return null;
  }
}

/** Whether an address is a sign-in, account, basket or checkout page, on
 *  any site. Such a page is never grounding for a page and never one of its
 *  sources (SPEC §7, 2026-10-10, issue 1393): a published page cited
 *  `/signin` as where a fact was read. */
export function isAccountPage(url: string): boolean {
  return (segmentsOf(url) ?? []).some((segment) => ACCOUNT.includes(segment));
}

/** Files a site serves to crawlers and agents, not to buyers: what they say
 *  is the platform's template (every Shopify store serves one `agents.md`). */
const MACHINE_FILES = ["agents.md", "llms.txt", "llms-full.txt", ".well-known"];
const FEED_FILE = /\.(?:xml|rss|atom)$/;
/** A visitor's privacy and cookie choices: a consent form, like the legal page it sits beside. */
const CONSENT = ["data-sharing-opt-out", "do-not-sell", "do-not-sell-my-personal-information", "privacy-choices", "your-privacy-choices", "cookie-settings", "cookie-preferences"];

/** Whether an address is never read for facts about the business: a gallery
 *  page, with or without a sort or filter on its address, an account page,
 *  a consent page, or a file for crawlers and agents. */
export function isNeverRead(url: string): boolean {
  const segments = segmentsOf(url) ?? [];
  return (
    isAccountPage(url) ||
    FEED_FILE.test(segments.at(-1) ?? "") ||
    segments.some(
      (segment, i) =>
        GALLERY.includes(segment) || MACHINE_FILES.includes(segment) || CONSENT.includes(segment) || (GALLERY_ENTRY.includes(segment) && i < segments.length - 1)
    )
  );
}

/** The pages the site's latest crawl lists, in its order, the home page's links first; all of them where it lists
 *  none. A page the site has taken down supplies no fact however recent its last stored read. */
export function listedPages<P extends { url: string }>(pages: readonly P[], inventory: readonly { url: string }[]): P[] {
  const address = (url: string): string => url.replace(/\/+$/, "");
  const at = new Map(inventory.map((row, i) => [address(row.url), i]));
  const listed = pages.filter((page) => at.has(address(page.url)));
  return listed.length === 0 ? [...pages] : listed.sort((x, y) => at.get(address(x.url))! - at.get(address(y.url))!);
}

/** Whether a page is read for facts at all: a legal page never is (§5,
 *  2026-10-03), nor any page `isNeverRead` names (2026-10-04). */
export function isReadForFacts(url: string): boolean {
  return derivePurpose({ url, title: "", h1: "" }) !== "legal" && !isNeverRead(url);
}
