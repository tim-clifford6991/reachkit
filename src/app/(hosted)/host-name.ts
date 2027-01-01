// The Host header as a name, and this deployment's own. No database import: the middleware reads it before every request.
import { env } from "@/lib/config/env";

/** Lower-cased, port and trailing dot removed: a header is whatever a client sent. A bracketed IPv6 literal keeps its
 *  brackets, so `[::1]:3000` is `[::1]`. */
export function normaliseHost(host: string): string {
  const trimmed = host.trim().toLowerCase();
  const withoutPort = trimmed.startsWith("[")
    ? trimmed.slice(0, trimmed.indexOf("]") + 1 || trimmed.length)
    : (trimmed.split(":")[0] ?? "");
  return withoutPort.endsWith(".") ? withoutPort.slice(0, -1) : withoutPort;
}

/** This deployment's own address, which is never a customer's host; an unparseable binding reads as `""`, which matches nothing. */
export function appHost(): string {
  try {
    return new URL(env.NEXT_PUBLIC_APP_URL).hostname.toLowerCase();
  } catch {
    return "";
  }
}
