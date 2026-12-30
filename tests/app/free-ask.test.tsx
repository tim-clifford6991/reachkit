// The free page's one switch, turned on: every ask on the website leads to the free page, and no visitor starts a free scan.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "@/lib/presentation/copy";
import { FREE_ASK_COPY } from "@/lib/presentation/copy/keys/free-ask";
import { memoryStore, newMemoryState } from "../mail/leads/memory-store";
import { applyEnvFixture } from "../mail/env-fixture";
import { setLeadStore } from "../stores";
import { panelReport } from "./scan-address/panel-report";
import { stepsAt } from "@/app/_poll/paced";

applyEnvFixture();
const claimed = vi.hoisted(() => ({ scans: vi.fn(), reruns: vi.fn(), sent: vi.fn(), referer: "" }));
vi.mock("@/lib/config/constants", async (original) => {
  const real = await original<typeof import("@/lib/config/constants")>();
  return { ...real, FREE_PAGE: { ...real.FREE_PAGE, open: true } };
});
vi.mock("@/lib/scan/admission", async (original) => ({ ...(await original<object>()), claimFreeScanSlot: claimed.scans }));
vi.mock("@/lib/scan/run", () => ({}));
vi.mock("@/lib/scan/retry", async (original) => ({ ...(await original<object>()), readRetryFacts: async () => ({ scanId: "s" }), retryOffer: () => ({ offered: true }), retryRunner: () => claimed.reruns }));
vi.mock("@/lib/market/coherence/offer", () => ({ correctionOffer: () => ({ offered: true, as: "first" }) }));
vi.mock("@/lib/scan/correction", () => ({
  readCorrectionFacts: async () => ({ scanId: "s", correctionState: "none" }),
  correctionRunner: () => claimed.reruns,
  advanceCorrectionState: claimed.reruns,
  freeCorrectionLeftRunning: claimed.reruns,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ referer: claimed.referer }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/pricing", useSearchParams: () => new URLSearchParams(), redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/app/(public)/first-page/actions", () => ({ sendWebsite: claimed.sent }));

const LABEL = copy("flow.site.button");
const OLD = copy("landing.submit.label");
const drawn = (element: React.JSX.Element): string => renderToStaticMarkup(element);
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe("no visitor starts a free scan", () => {
  it("a scan press, from a page or a tab opened before, leads to the free page with the website kept", async () => {
    const { POST } = await import("@/app/api/scan/route");
    const url = "https://reachkit.example/api/scan";
    const answer = await POST(new Request(url, json({ value: "Bakery.example", smoke: true, rescan: "incomplete" })));
    expect(await answer.json()).toEqual({ ok: true, location: "/first-page?website=Bakery.example" });
    // Cut in the middle of an emoji.
    expect((await POST(new Request(url, json({ value: `${"a".repeat(299)}\u{1F370}` })))).status).toBe(200);
    const form = await POST(new Request(url, { method: "POST", body: new URLSearchParams({ value: "bakery.example" }) }));
    expect([form.status, form.headers.get("location")]).toEqual([303, "https://reachkit.example/first-page?website=bakery.example"]);
    expect(claimed.scans).not.toHaveBeenCalled();
  });

  it("a report is not measured again, whole, in part or for another market", async () => {
    const params = { params: Promise.resolve({ domain: "bakery.com" }) };
    const [retry, correct] = await Promise.all([import("@/app/api/report/[domain]/retry/route"), import("@/app/api/report/[domain]/correct/route")]);
    const answers = [
      await retry.POST(new Request("https://reachkit.example/r", json({ part: "ai_answers" })), params),
      await correct.POST(new Request("https://reachkit.example/c", json({ category: "bakeries" })), params),
    ];
    for (const answer of answers) expect(await answer.json()).toEqual({ ok: false, refused: "scanning_unavailable" });
    expect(claimed.reruns).not.toHaveBeenCalled();
  });

  it("a report takes no address for a page of its own", async () => {
    const state = newMemoryState();
    state.scans.set("scan-1", "bakery.example");
    setLeadStore(memoryStore(state));
    const { captureLead } = await import("@/lib/mail/leads/capture");
    expect(await captureLead({ scanId: "scan-1", email: "anna@bakery.example", network: "n" as never })).toEqual({ captured: false, reason: "unavailable" });
    setLeadStore(null);
  });
});

describe("every ask names the free page", () => {
  it("the closing, a tool's closing, the legal pages' band, the header, the footer and a removed page", async () => {
    const [asks, { ToolClose }, { Header }, { Footer }, gone] = await Promise.all([import("@/app/(public)/_offer/asks"), import("@/app/(public)/tools/_check/ToolClose"), import("@/app/(public)/_chrome/Header"), import("@/app/(public)/_chrome/Footer"), import("@/app/(public)/gone/route")]);
    const pages = [drawn(<asks.ScoreTeaser />), drawn(<ToolClose tool="onpagecheck" site="bakery.example" />), drawn(<asks.PurpleBand />), drawn(<Header />), drawn(<Footer />), await gone.GET().text()];
    for (const html of pages) {
      expect(html).toContain(LABEL);
      expect(html).not.toContain(OLD);
    }
    // A tool hands over the website it just checked, and its own tag.
    expect(pages[1]).toContain('value="bakery.example"');
    expect(pages[1]).toContain('name="ref" value="onpagecheck"');
    // The picture says it is an example.
    expect(pages[0]).toMatch(new RegExp(`data-testid="finished-page"[\\s\\S]*${copy("how.example")}`));
  });

  it.each([true, false])("after the launch price the banner's link and the header button below it say different words, switch on: %s", async (open) => {
    const [{ FREE_PAGE }, { turned }, { OfferBanner }, { Header }] = await Promise.all([import("@/lib/config/constants"), import("@/lib/free-page/turn"), import("@/app/(public)/_chrome/OfferBanner"), import("@/app/(public)/_chrome/Header")]);
    vi.useFakeTimers({ now: new Date("2027-01-16T01:00:00Z"), toFake: ["Date"] });
    Object.assign(FREE_PAGE, { open });
    try {
      const button = turned("landing.submit.label"), banner = drawn(<OfferBanner />);
      expect(drawn(<Header />)).toContain(button);
      expect(banner).toContain(copy("offer.banner.act"));
      expect(banner).not.toContain(button);
    } finally {
      Object.assign(FREE_PAGE, { open: true });
      vi.useRealTimers();
    }
  });

  it.each(["saas", "local"] as const)("the %s report asks with its own website in the field and offers no new scan", async (which) => {
    const report = panelReport(which);
    const { AddressView } = await import("@/app/(public)/scan/[domain]/_address/view");
    const state = { kind: "report" as const, report, notice: null, control: { kind: "rescan" as const, because: "age" as const }, correction: { offered: true as const, as: "first" as const }, retryParts: ["free_page" as const, "ai_answers" as const] };
    const html = drawn(<AddressView state={state} />);
    expect(html).toContain(`value="${report.domain}"`);
    for (const gone of ["control.rescan-age", "control.retry-part", "verdict.not-your-market"] as const) expect(html).not.toContain(copy(gone));
    expect(html).not.toMatch(/\/api\/scan|lead-form/);
    // A customer's website gets no free page, so its report asks with an empty field.
    expect(drawn(<AddressView state={{ ...state, site: true }} />)).not.toContain(`value="${report.domain}"`);
  });

  it("a website with no report is offered the free page, and nothing is started", async () => {
    const { AddressView } = await import("@/app/(public)/scan/[domain]/_address/view");
    const html = drawn(<AddressView state={{ kind: "starting", domain: "bakery.example" as never }} />);
    expect(html).toContain(copy("turn.report.none"));
    expect(html).toContain('value="bakery.example"');
  });

  it("a removed report, on screen and as the document its address answers with, and the pricing question", async () => {
    const { RemovedView, removedDocument } = await import("@/app/(public)/scan/[domain]/_address/removal");
    for (const html of [drawn(<RemovedView domain={"bakery.example" as never} />), removedDocument("bakery.example" as never)]) {
      expect(html).toContain(LABEL);
      expect(html).toContain("To bring it back, write to");
      expect(html).not.toMatch(/>[^<]*scan/i);
    }
    const { default: Pricing } = await import("@/app/(public)/pricing/page");
    const pricing = drawn(<Pricing />);
    expect(pricing).toContain(copy("turn.trial"));
    expect(pricing).not.toContain(copy("landing.faq.trial.a"));
  });

  it("no comparison or answer offers the free scan beside it, and each says an email address is asked for", async () => {
    const { ANSWERS, COMPARISONS } = await import("@/app/(public)/_library");
    const body = (page: Record<string, unknown>): string => JSON.stringify({ ...page, description: "" });
    for (const page of [...COMPARISONS, ...ANSWERS]) expect(body(page as never), page.slug).not.toMatch(/free scan|scan is free|scans? [^.]{0,30}free/i);
    for (const slug of ["seobility", "seobility-competitor-analysis", "semrush"]) expect(COMPARISONS.find((page) => page.slug === slug)?.intro, slug).toContain("asks for your email address");
    expect(body(ANSWERS[0] as never)).toContain("only an email address to send it to");
  });

  it("the field's press says which page and which link it came from, never another site's address", async () => {
    const { askForPage } = await import("@/app/(public)/_landing/actions");
    const from = async (referer: string, tool?: string): Promise<unknown[]> => {
      claimed.referer = referer;
      const form = new FormData();
      if (tool !== undefined) form.set("ref", tool);
      await askForPage({}, form);
      return [form.get("from"), form.get("ref")];
    };
    const own = process.env.NEXT_PUBLIC_APP_URL!;
    expect(await from(`${own}/pricing?ref=linkedin`)).toEqual(["/pricing", "linkedin"]);
    expect(await from(`${own}/tools/on-page-check?url=x`, "onpagecheck")).toEqual(["/tools/on-page-check", "onpagecheck"]);
    expect(await from("https://elsewhere.example/a?ref=x")).toEqual(["", ""]);
  });
});

it("the terms and the privacy notice carry the approved sentences, and no word of the old ones", async () => {
  const { PRIVACY, TERMS } = await import("@/app/(public)/_legal/documents");
  const [privacy, terms] = [copy(PRIVACY.body, PRIVACY.vars), copy(TERMS.body, TERMS.vars)];
  for (const [key, text] of Object.entries(FREE_ASK_COPY)) {
    if (/^turn\.terms\./.test(key)) expect(terms).toContain(text);
    if (/^turn\.privacy\.(?!note)/.test(key)) expect(privacy).toContain(text);
  }
  expect(terms + privacy).not.toMatch(/free report costs nothing|up to three short follow-ups|stays with that report/);
});

it("ticks the waiting screen's stages one at a time, though several finished between two reads", () => {
  // The page may be written before ChatGPT answered: the third stage is still under way.
  const read = ["done", "done", "now", "done", "now"] as const;
  expect([0, 1, 2, 3].map((ticked) => stepsAt(read, ticked))).toEqual([
    ["now", "next", "next", "next", "next"],
    ["done", "now", "next", "next", "next"],
    ["done", "done", "now", "now", "next"],
    read,
  ]);
});
