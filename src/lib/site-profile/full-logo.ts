// DESIGN §2 Logo route — the full brand logo the free scan keeps beside its square mark.
//
// Read off the same home document as the mark (`logo.ts`): an inline `<svg>` in the home link or the header, then
// the header's logo `<img>`. It is kept only when it is **this company's and legible**, because a wrong logo on
// the landing is worse than none:
//
// - **This company's:** the artwork itself names the company — its file name, or an SVG's `<title>`, `aria-label`
//   or `id` holds the domain label, the company name, one of its long words or its initials. `alt` and the link's
//   label are not evidence: templates fill them with the site's name whatever the picture draws. A known
//   placeholder ("logoipsum", "your logo") never is.
// - **Legible:** its opaque pixels, rendered by sharp, decide `light` (needs a dark tile) or `dark` (a light tile);
//   artwork that draws nothing, or is both near-white and dark, has no tile it reads on and is not kept.
//
// The square mark is never read or written here; it stays the fallback for every reader.
import { safeFetch } from "@/lib/egress/safe-fetch";
import { SITE_LOGO } from "@/lib/config/constants";
import { attributes, resolve, sniffLogo, type LogoFetch, type SiteLogo } from "./logo";

export type LogoTone = "light" | "dark";
export interface FullLogo extends SiteLogo {
  tone: LogoTone;
}
/** A definite answer: the logo kept, or why none is. */
export type FullLogoVerdict = { kept: FullLogo; reason: "kept" } | { kept: null; reason: string };

interface Candidate {
  source: string;
  evidence: string;
  inline?: string;
}

const HEADERS_RE = /<header[\s>][\s\S]*?<\/header>/gi;
const LINK_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const SVG_RE = /<svg\b([^>]*)>[\s\S]*?<\/svg>/gi;
const IMG_RE = /<img\b([^>]*)>/gi;
const LD_RE = /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
const PLACEHOLDER_RE = /logoipsum|yourlogo|placeholder/;

const words = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== "");

/** Whether the evidence on the artwork names this company. */
export function namesCompany(evidence: string, company: string, domain: string): boolean {
  const tokens = words(evidence);
  const squashed = tokens.join("");
  const label = domain.replace(/^www\./, "").split(".")[0] ?? "";
  const name = words(company.replace(/['’]/g, ""));
  const long = name.filter((w) => w.length >= 3);
  const initials = long.length >= 2 ? long.map((w) => w[0]).join("") : "";
  return (
    (label.length >= 3 && squashed.includes(label)) ||
    (name.join("").length >= 3 && squashed.includes(name.join(""))) ||
    name.some((w) => w.length >= 4 && squashed.includes(w)) ||
    (initials !== "" && tokens.includes(initials))
  );
}

/** A file's own name: the last path segment without its extension, a Webflow id prefix or an Astro hash. */
function fileName(url: string): string {
  try {
    const parsed = new URL(url);
    const inner = parsed.pathname.endsWith("/_next/image") ? parsed.searchParams.get("url") : null;
    const last = decodeURIComponent((inner ?? parsed.pathname).split("/").pop() ?? "");
    return last.replace(/\.[a-z0-9]+$/i, "").replace(/^[0-9a-f]{24}_/i, "").replace(/\.[A-Za-z0-9_-]{8}$/, "");
  } catch {
    return "";
  }
}

/** An inline SVG as a standalone document; `currentColor` and page CSS are left to draw black, as an `<img>` of it will. */
function standalone(svg: string): string {
  let out = /^<svg\b[^>]*\bxmlns\s*=/i.test(svg) ? svg : svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (/\bxlink:/i.test(out) && !/\bxmlns:xlink\s*=/i.test(out))
    out = out.replace(/^<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  return out;
}

/** Every `logo` an Organization's JSON-LD declares, as an address or an ImageObject's `url`. */
function ldLogos(html: string): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v === null || typeof v !== "object") return;
    for (const [key, x] of Object.entries(v)) {
      const url = typeof x === "string" ? x : (x as { url?: unknown } | null)?.url;
      if (key === "logo" && typeof url === "string") out.push(url);
      else walk(x);
    }
  };
  for (const m of html.matchAll(LD_RE)) {
    try {
      walk(JSON.parse(m[1] ?? ""));
    } catch {
      continue;
    }
  }
  return out;
}

/** The full-logo candidates that name the company: inline SVG first because it needs no fetch, then the
 *  home link's and the headers' logo images, then the JSON-LD logo. */
export function fullLogoCandidates(a: { html: string; homeUrl: string; company: string; domain: string }): Candidate[] {
  const bare = (host: string): string => host.replace(/^www\./, "");
  const homeLinks = [...a.html.matchAll(LINK_RE)]
    .filter((m) => {
      const href = resolve(attributes(m[1] ?? "").get("href"), a.homeUrl);
      if (href === null) return false;
      const url = new URL(href);
      return bare(url.hostname) === bare(new URL(a.homeUrl).hostname) && /^\/?$/.test(url.pathname);
    })
    .map((m) => m[2] ?? "");
  const headers = [...a.html.matchAll(HEADERS_RE)].map((m) => m[0]);
  const inline = [...homeLinks, ...headers].flatMap((zone) =>
    [...zone.matchAll(SVG_RE)].map((m) => {
      const attrs = attributes(m[1] ?? "");
      const title = /<title\b[^>]*>([^<]*)<\/title>/i.exec(m[0])?.[1] ?? "";
      const evidence = `${title} ${attrs.get("aria-label") ?? ""} ${attrs.get("id") ?? ""}`;
      return { source: `${a.homeUrl}#inline-svg`, evidence, inline: standalone(m[0]) };
    }),
  );
  const images = [
    ...homeLinks.flatMap((zone) => [...zone.matchAll(IMG_RE)].map((m) => attributes(m[1] ?? ""))),
    ...headers.flatMap((zone) =>
      [...zone.matchAll(IMG_RE)]
        .map((m) => attributes(m[1] ?? ""))
        .filter((at) => /logo/i.test(`${at.get("class") ?? ""} ${at.get("id") ?? ""} ${at.get("src") ?? ""} ${at.get("alt") ?? ""}`)),
    ),
  ].map((at) => at.get("src") ?? at.get("data-src") ?? at.get("srcset")?.split(/\s/)[0]);
  const addressed = [...images, ...ldLogos(a.html)]
    .map((src) => resolve(src, a.homeUrl))
    .filter((url): url is string => url !== null)
    .map((url) => ({ source: url, evidence: fileName(url) }));
  const seen = new Set<string>();
  const all: Candidate[] = [...inline, ...addressed];
  return all.filter((c) => {
    const key = c.inline ?? c.source;
    if (seen.has(key)) return false;
    seen.add(key);
    return namesCompany(c.evidence, a.company, a.domain) && !PLACEHOLDER_RE.test(words(c.evidence).join(""));
  });
}

/** The artwork's tone, or why it has none, from its opaque pixels. `null` where sharp cannot be loaded. */
export async function toneOf(bytes: Buffer): Promise<LogoTone | "empty" | "mixed" | "unreadable" | null> {
  const sharp = await import("sharp").then((m) => m.default, () => null);
  if (sharp === null) return null;
  let data: Buffer;
  try {
    data = await sharp(bytes).resize({ height: 48 }).ensureAlpha().raw().toBuffer();
  } catch {
    return "unreadable";
  }
  const { TONE } = SITE_LOGO;
  let opaque = 0;
  let white = 0;
  let dark = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 128) continue;
    opaque += 1;
    const l = 0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0);
    if (l >= TONE.WHITE_L) white += 1;
    else if (l <= TONE.DARK_L) dark += 1;
  }
  const cover = opaque / (data.length / 4);
  if (cover < TONE.EMPTY) return "empty";
  if (cover >= TONE.OPAQUE) return "dark";
  const w = white / opaque;
  const d = dark / opaque;
  if (w >= TONE.LIGHT && d < TONE.DARK) return "light";
  if (w >= TONE.MIXED && d >= TONE.DARK) return "mixed";
  return "dark";
}

/**
 * The site's full logo, or why it keeps none; `null` where nothing could be read in time, which says nothing about
 * the site and must not clear one an earlier pass kept. Never throws.
 */
export async function captureFullLogo(
  a: { html: string; homeUrl: string; company: string; domain: string },
  fetcher: LogoFetch = safeFetch,
): Promise<FullLogoVerdict | null> {
  const candidates = fullLogoCandidates(a).slice(0, SITE_LOGO.MAX_TRIES);
  if (candidates.length === 0) return { kept: null, reason: "no logo that names the company" };
  const signal = AbortSignal.timeout(SITE_LOGO.BUDGET_MS);
  let reason: string | null = null;
  for (const c of candidates) {
    if (signal.aborted) break;
    let bytes: Buffer | undefined = c.inline === undefined ? undefined : Buffer.from(c.inline, "utf8");
    if (bytes === undefined) {
      try {
        const read = await fetcher(c.source, {
          timeoutMs: SITE_LOGO.BUDGET_MS,
          maxBytes: SITE_LOGO.MAX_BYTES,
          userAgent: "reachkit-measure",
          keepRaw: true,
          signal,
        });
        if (!read.ok && read.reason === "too_large") reason = "over the size cap";
        if (!read.ok || read.status !== 200) continue;
        bytes = read.raw;
      } catch {
        continue;
      }
    }
    const type = bytes === undefined ? null : sniffLogo(bytes);
    if (bytes === undefined || type === null || bytes.length > SITE_LOGO.MAX_BYTES) {
      reason = "not a picture within the size cap";
      continue;
    }
    const tone = await toneOf(bytes);
    if (tone === null) return null;
    if (tone === "light" || tone === "dark") return { kept: { bytes, type, source: c.source, tone }, reason: "kept" };
    reason = tone === "mixed" ? "near-white and dark at once" : tone === "empty" ? "draws nothing" : "unreadable";
  }
  return reason === null ? null : { kept: null, reason };
}
