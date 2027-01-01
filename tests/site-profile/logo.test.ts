// A page served in a picture's place is never kept as the logo.
import { describe, expect, it } from "vitest";
import { captureLogo } from "@/lib/site-profile/logo";
import type { FetchOutcome } from "@/lib/egress/types";

const HOME = "https://harbour.example/";

function ok(raw: Buffer): FetchOutcome {
  return {
    ok: true,
    status: 200,
    url: "",
    html: raw.toString("utf8"),
    bytes: raw.length,
    readAt: new Date(),
    headers: {},
    raw,
  };
}

describe("usable is decided by the bytes", () => {
  it("keeps a picture and skips a page served in its place", async () => {
    const html = `<link rel="apple-touch-icon" href="/gone.png"><link rel="icon" type="image/svg+xml" href="/mark.svg">`;
    const reads: string[] = [];
    const logo = await captureLogo({ html, homeUrl: HOME }, async (url) => {
      reads.push(url);
      return url.endsWith("gone.png")
        ? ok(Buffer.from("<!doctype html><p>Not found</p>"))
        : ok(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    });
    expect(reads).toEqual([
      "https://harbour.example/gone.png",
      "https://harbour.example/mark.svg",
    ]);
    expect(logo?.type).toBe("image/svg+xml");
    expect(logo?.source).toBe("https://harbour.example/mark.svg");
  });
});
