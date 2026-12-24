// tests/app/overview/unconnected.test.tsx — SPEC §5 (2026-09-20): Overview
// while the hosted address waits for its DNS record, as board OverviewDNS
// draws it.
//
// The real `/app` page, driven from rows: the head, the one setting in three
// steps with its values and the check, help with this step, and the first
// page waiting to go live; no ladder and no go-live time (Q11). The same page
// over a live host is the ordinary Overview.
import { applyEnvFixture } from "../../mail/env-fixture";

applyEnvFixture();
// The edge every customer's record points at, as the board shows it.
const EDGE = "hosted.reachkit.app";
process.env.HOSTED_EDGE_CNAME_TARGET = EDGE;

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { fakeDb, type FakeDb } from "../../publish/harness";

const db: FakeDb = fakeDb();
// Under `@/lib/db`, not in its place: vitest hands the real module to one of two overlapping imports of a mocked one, and the page's reads overlap.
vi.mock("@supabase/supabase-js", () => ({ createClient: () => db.client }));
vi.mock(import("@/lib/account/identity/session"), async (original) => {
  const signedIn = async () => ({ userId: ACCOUNT.userId, site: { id: SITE_ID, user_id: ACCOUNT.userId, domain: ACCOUNT.domain, timezone: ZONE, created_at: ACCOUNT.createdAt.toISOString(), setup_completed_at: null } });
  return { ...(await original()), pageAccount: signedIn, currentAccount: signedIn };
});
vi.mock("@/lib/opportunities", () => ({
  supplyDepth: async () => ({ unused: 9, total: 12 }),
  supplyMeasured: async () => true,
  supplyState: async () => "measured",
  readWeek: async () => [],
}));

import { LIVE_ACCOUNT } from "../accounts";
const { default: OverviewPage } = await import("@/app/(account)/app/(tabs)/(overview)/page");
const { copy } = await import("@/lib/presentation/copy");

const ZONE = "America/Chicago";
const ACCOUNT = { ...LIVE_ACCOUNT, timeZone: ZONE };
const SITE_ID = ACCOUNT.siteId;
// 10:00 AM in Chicago; the hourly check ran at 9:00 AM; setup was yesterday.
const NOW = new Date("2026-10-09T15:00:00.000Z");
const CHECKED_AT = "2026-10-09T14:00:00.000Z";
const SET_UP_AT = "2026-10-08T15:00:00.000Z";
const TITLE = "Emergency Plumber in Austin: What to Do in the First Hour";

/** A local plumber's guides and a SaaS help centre (Q2). */
const PLUMBER = { label: "help", domain: "harborplumbing.example" };
const SAAS = { label: "guides", domain: "acmecrm.example" };

function seed(destination: { kind: "hosted"; hostname: string; state: "pending_dns" | "live" }): void {
  db.seed("destinations", [
    {
      id: "dest-1",
      site_id: SITE_ID,
      kind: destination.kind,
      hostname: destination.hostname,
      hostname_state: destination.state,
      hostname_checked_at: CHECKED_AT,
      created_at: SET_UP_AT,
      config: null,
      health: "ok",
      health_reason: null,
      deleted_at: null,
    },
  ]);
}

async function screen(): Promise<{ h1: string; html: string; text: string }> {
  const html = renderToStaticMarkup(await OverviewPage());
  const text = html
    .replace(/<[^>]+>/gu, " ")
    .replace(/&#x27;/gu, "'")
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ");
  return { h1: /<h1[^>]*>(.*?)<\/h1>/u.exec(html)?.[1] ?? "", html, text };
}

/** The strings the arm draws, in the board's order. */
function boardOrder(customer: { label: string; domain: string }): string[] {
  return [
    copy("overview.connect.day", { n: "2" }),
    copy("overview.connect.head.ready"),
    copy("overview.connect.lead.ready"),
    copy("overview.connect.eyebrow"),
    copy("overview.connect.title"),
    copy("overview.connect.step.open"),
    copy("overview.connect.step.open.line", { domain: customer.domain }),
    copy("overview.connect.step.paste"),
    copy("overview.connect.step.rest"),
    copy("overview.connect.step.rest.line", { host: `${customer.label}.${customer.domain}` }),
    "Type",
    "CNAME",
    "Name",
    customer.label,
    "Value",
    EDGE,
    copy("overview.connect.check"),
    copy("overview.connect.checked", { time: "9:00 AM" }),
    copy("settings.destination.check.wait"),
    copy("overview.connect.other"),
    copy("setup.connect.steps.guide"),
    copy("overview.connect.later"),
    copy("overview.connect.page.eyebrow"),
    TITLE,
    copy("overview.connect.page.read"),
    copy("overview.connect.progress"),
  ];
}

beforeEach(() => {
  db.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db.seed("sites", [
    {
      id: SITE_ID,
      user_id: ACCOUNT.userId,
      domain: ACCOUNT.domain,
      timezone: ZONE,
      competitors: [],
      veto_hours: 24,
      publish_time: "16:00",
      publishing_enabled: true,
    },
  ]);
  db.seed("publications", []);
  // The first page, in review, its window ending at 4:00 PM today.
  db.seed("drafts", [
    {
      id: "d1",
      site_id: SITE_ID,
      state: "in_review",
      title: TITLE,
      scheduled_for: "2026-10-09",
      created_at: "2026-10-08T16:00:00.000Z",
      veto_deadline: "2026-10-09T21:00:00.000Z",
    },
  ]);
  db.seed("scans", []);
});

afterEach(() => {
  vi.useRealTimers();
});

beforeAll(async () => {
  await Promise.all([
    import("@/app/(account)/app/_overview/store"),
    import("@/app/(account)/app/_overview/ConnectAddress"),
    import("@/app/(account)/app/_shell/store"),
  ]);
}, 60_000);

describe("Overview for an address not connected yet", () => {
  it.each([PLUMBER, SAAS])("$domain: the board's head, steps, values, check, other ways and first page, in order", async (customer) => {
    seed({ kind: "hosted", hostname: `${customer.label}.${customer.domain}`, state: "pending_dns" });
    const { h1, html, text } = await screen();

    expect(h1).toBe(copy("overview.connect.head.ready"));
    let at = -1;
    for (const line of boardOrder(customer)) {
      const next = text.indexOf(line, at + 1);
      expect(next, `"${line}" after position ${at}`).toBeGreaterThan(at);
      at = next;
    }
    for (const key of ["overview.connect.copy.type", "overview.connect.copy.name", "overview.connect.copy.value"] as const) {
      expect(html).toContain(`aria-label="${copy(key)}"`);
    }
    expect(html).toContain(`data-host="${customer.label}.${customer.domain}"`);
  });
});
