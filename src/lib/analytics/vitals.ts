// What one page view's speed beacon may become: the closed properties of `web_vitals`, or nothing.
import { WEB_VITALS_DAILY_CAP } from "@/lib/config/constants";
import type { WebVitals } from "./index";

/** The largest beacon read; the reporter's own is well under it. */
export const VITALS_MAX_BYTES = 512;

/** A minute: a longer reading is a tab left in the background, not a load time. */
const MAX_MS = 60_000;

/** The pattern of a pathname, so no domain, id or address ever leaves this server. */
export function routePattern(path: string): string {
  const [, first = "", second, third] = path.split("/");
  if (first === "") return "/";
  if (first === "scan" && second && third === undefined) return "/scan/[domain]";
  if (first === "app") {
    // The screens named slow get their own row; a draft's id never leaves.
    if (second === "calendar" || second === "business" || second === "settings") return `/app/${second}`;
    if (second === "draft" && third) return "/app/draft/[id]";
    return second ? "/app/[tab]" : "/app";
  }
  if (["pricing", "scans", "signin", "setup"].includes(first) && second === undefined) return `/${first}`;
  return "other";
}

function deviceOf(h: Headers): WebVitals["device"] {
  // Android tablets send `?0`, so only a `?1` settles it without the user agent.
  if (h.get("sec-ch-ua-mobile") === "?1") return "mobile";
  const ua = h.get("user-agent") ?? "";
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return "tablet";
  return /Mobi|iPhone|Android/i.test(ua) ? "mobile" : "desktop";
}

// Absent is fine; present and not a plausible duration refuses the whole beacon.
function ms(v: unknown): number | undefined | null {
  if (v === undefined) return undefined;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_MS ? Math.round(v) : null;
}

// Per instance and in memory: a bound against a flood, not a meter.
let today = { day: "", sent: 0 };

/** The event a beacon becomes, or null for a cross-site post, an oversized or malformed body, or a day over the cap. */
export function vitalsEvent(h: Headers, body: string, now = new Date()): WebVitals | null {
  if (h.get("sec-fetch-site") !== "same-origin" || body.length > VITALS_MAX_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || typeof (raw as { path?: unknown }).path !== "string") return null;
  const r = raw as Record<string, unknown>;
  const [lcp, inp, ttfb] = [ms(r.lcp), ms(r.inp), ms(r.ttfb)];
  if (lcp === null || inp === null || ttfb === null || (lcp ?? inp ?? ttfb) === undefined) return null;

  const day = now.toISOString().slice(0, 10);
  if (today.day !== day) today = { day, sent: 0 };
  if (++today.sent > WEB_VITALS_DAILY_CAP) return null;

  const country = h.get("x-vercel-ip-country") ?? "";
  return {
    lcp,
    inp,
    ttfb,
    route: routePattern(r.path as string),
    country: /^[A-Z]{2}$/.test(country) ? country : undefined,
    device: deviceOf(h),
    nav: r.nav === "back_forward" ? "back_forward" : "navigate",
  };
}
