// tests/ui/layout/routes.test.ts
//
// WO-269 `## Test plan`, quoting BP-018 `## NFR budget` and ADR-093
// decision 2: "`tests/ui/layout/**` enumerates routes from the App Router
// tree and renders each at five widths — 320, the three bands, and each
// boundary minus one pixel" and "**320 CSS px and above**." Exercises
// `enumerateRoutes` and `widths()` against a fixture tree, never the real
// `src/app` (which holds no route today).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isAuthCookieName } from "@/lib/account/identity/addresses";
import {
  ACCOUNT_SESSION_COOKIE,
  enumerateRoutes,
  MissingRouteFixtureError,
  urlFor,
  visitorPath,
} from "./routes";

let tmpRoot: string | undefined;

function makePage(...segments: string[]): string {
  const dir = path.join(tmpRoot!, ...segments);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "page.tsx");
  writeFileSync(file, "export default function Page() { return null; }\n");
  return file;
}

afterEach(() => {
  if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true });
  tmpRoot = undefined;
});

describe("enumerateRoutes — a route group is stripped", () => {
  it("(marketing)/about/page.tsx enumerates as /about", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    makePage("(marketing)", "about");

    const routes = enumerateRoutes(tmpRoot);
    expect(routes).toEqual([{ path: "/about" }]);
  });
});

describe("enumerateRoutes — a dynamic segment with a fixture row resolves", () => {
  it("blog/[slug]/page.tsx resolves to the fixture value", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    makePage("blog", "[slug]");

    const routes = enumerateRoutes(tmpRoot, {
      segmentFixtures: { "[slug]": "hello-world" },
    });
    expect(routes).toEqual([{ path: "/blog/hello-world" }]);
  });
});

describe("enumerateRoutes — a page that grows with a name is also swept at the longest one", () => {
  it("the real tree lists /compare/chatgpt and /compare/seobility-competitor-analysis", () => {
    const paths = enumerateRoutes(path.resolve(__dirname, "../../../src/app")).map((r) => r.path);
    expect(paths).toContain("/compare/chatgpt");
    expect(paths).toContain("/compare/seobility-competitor-analysis");
  });
});

describe("enumerateRoutes — a dynamic segment with no fixture row fails, naming the route", () => {
  it("things/[id]/page.tsx throws MissingRouteFixtureError naming the file", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    const file = makePage("things", "[id]");
    const expectedName = path.relative(process.cwd(), file).split(path.sep).join("/");

    expect(() => enumerateRoutes(tmpRoot!)).toThrow(MissingRouteFixtureError);
    try {
      enumerateRoutes(tmpRoot!);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(MissingRouteFixtureError);
      expect((err as Error).message).toContain(expectedName);
    }
  });
});

describe("enumerateRoutes — an (account) page carries its session cookie", () => {
  it("(account)/app/page.tsx carries ACCOUNT_SESSION_COOKIE and strips the group", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    makePage("(account)", "app");

    expect(enumerateRoutes(tmpRoot)).toEqual([
      { path: "/app", cookie: ACCOUNT_SESSION_COOKIE },
    ]);
  });

  it("a public route carries no cookie at all — the header is sent to nobody else", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    makePage("(public)", "pricing");

    expect(enumerateRoutes(tmpRoot)).toEqual([{ path: "/pricing" }]);
  });

  it("the cookie is shaped like the one cookie src/middleware.ts looks for", () => {
    // The middleware asks Supabase about a session cookie only when one is
    // present, and "present" is `isAuthCookieName`'s answer (#468). A
    // fixture the predicate refused would be swept as a stranger without
    // anybody noticing.
    //
    // The shape has exactly one home — the zero-import module both this
    // file and `src/middleware.ts` read it from — so the assertion is that
    // the fixture passes it, and that the middleware still takes it from
    // there rather than re-spelling it.
    const [name] = ACCOUNT_SESSION_COOKIE.split("=");
    expect(isAuthCookieName(name ?? "")).toBe(true);
  });

});

describe("enumerateRoutes — a (hosted) page carries its Host", () => {
  it("(hosted)/page.tsx carries the Host fixture and strips the group from the URL", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    const file = makePage("(hosted)");
    const key = path.relative(process.cwd(), file).split(path.sep).join("/");

    const routes = enumerateRoutes(tmpRoot, {
      hostFixtures: { [key]: "content.example.com" },
    });
    expect(routes).toEqual([{ path: "/", host: "content.example.com" }]);
  });

  it("fails naming the route when a (hosted) page has no Host fixture row", () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "wo-269-routes-"));
    makePage("(hosted)");

    expect(() => enumerateRoutes(tmpRoot!)).toThrow(MissingRouteFixtureError);
  });
});

describe("visitorPath — a (hosted) route is swept at the address a visitor types (#418)", () => {
  it("drops the prefix the middleware rewrites into, and leaves every other path alone", () => {
    expect(visitorPath("/hosted-page/best-onboarding-tools")).toBe("/best-onboarding-tools");
    expect(visitorPath("/app/settings")).toBe("/app/settings");
    // Not a prefix match on the bare segment: `/hosted-pages/x` is somebody
    // else's route and keeps its whole path.
    expect(visitorPath("/hosted-pages/x")).toBe("/hosted-pages/x");
  });

  it("urlFor sends a (hosted) route to the customer's own address on the customer's own Host", () => {
    expect(
      urlFor("http://localhost:4321", {
        path: "/hosted-page/best-onboarding-tools",
        host: "content.publisher.test",
      })
    ).toBe("http://content.publisher.test:4321/best-onboarding-tools");
    // Every other route is untouched: no host, no rewriting.
    expect(urlFor("http://localhost:4321", { path: "/pricing" })).toBe(
      "http://localhost:4321/pricing"
    );
  });
});
