// RFC 9116: where a security researcher reports a finding.
import { cacheLife } from "next/cache";
import { PUBLIC_ORIGIN } from "../../_chrome/canonical";

// RFC 9116 §2.5.5 recommends an expiry less than a year away.
const LIFETIME_MS = 364 * 24 * 60 * 60 * 1000;

export async function GET(request: Request): Promise<Response> {
  const origin = PUBLIC_ORIGIN ?? new URL(request.url).origin;
  const body = [
    "Contact: mailto:hello@reachkit.app",
    `Expires: ${await expires()}`,
    "Preferred-Languages: en",
    `Canonical: ${new URL("/.well-known/security.txt", origin).toString()}`,
    "",
  ].join("\n");
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** Stamped at build and kept, so every deploy renews it. */
async function expires(): Promise<string> {
  "use cache";
  cacheLife("max");
  return new Date(Date.now() + LIFETIME_MS).toISOString();
}
