// SPEC §5 — a host counts as live only once its page answers over HTTPS. Any HTTP answer, whatever its status, proves
// the handshake; `robots.txt` is a route every hosted host serves. 0¢, no vendor, and the egress rules apply unchanged.
import { CROSS_LINKS } from "@/lib/config/constants";
import { safeFetch } from "./safe-fetch";

/** `unknown` is no address, or one the egress rules refuse: nothing learned about the page, so nothing is written. */
export type HttpsRead = "pass" | "miss" | "unknown";

async function once(host: string): Promise<HttpsRead> {
  const read = await safeFetch(`https://${host}/robots.txt`, { userAgent: "reachkit-verify", respectRobots: false, timeoutMs: CROSS_LINKS.CHECK_TIMEOUT_MS });
  if (read.ok) return "pass";
  if (read.reason === "refused" || read.reason === "timeout") return "miss";
  return read.reason === "dns" || read.reason === "blocked_by_policy" ? "unknown" : "pass";
}

/** One miss never decides: it is read once more, and only two in a row are a miss. */
export async function httpsRead(host: string): Promise<HttpsRead> {
  const first = await once(host);
  return first === "miss" ? once(host) : first;
}
