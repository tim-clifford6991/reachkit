// tests/mail/vendor/idempotency-1573.test.ts — every Resend request carries
// `Idempotency-Key: {kind}/{recipient and event}`, read off the request the
// SDK writes, so a retried send is one mail.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";

applyEnvFixture();

const keys: string[] = [];
const { sendViaVendor } = await import("../../../src/lib/mail/vendor/resend");
const { __setVendorTransportForTesting } = await import("../resend-stub");
const { MAIL_KINDS } = await import("../../../src/lib/mail/kinds");
type MailKind = import("../../../src/lib/mail/kinds").MailKind;

const KINDS = Object.keys(MAIL_KINDS) as MailKind[];
const mail = (kind: MailKind, text = "the text body", event = "draft-1") => ({
  event,
  kind,
  to: "reader@example.com",
  subject: "A subject",
  html: "<p>the html body</p>",
  text,
});

beforeEach(() => {
  keys.length = 0;
  __setVendorTransportForTesting(async (_payload, key) => ({ status: 200, headers: {}, body: JSON.stringify({ id: `vendor-${keys.push(key)}` }) }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T09:30:00Z"));
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  __setVendorTransportForTesting(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Idempotency-Key on every send", () => {
  it.each(KINDS)("%s carries {kind}/{recipient and event}", async (kind) => {
    await expect(sendViaVendor(mail(kind))).resolves.toMatchObject({ ok: true });
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(new RegExp(`^${kind}/[0-9a-f]{32}$`));
  });

  it("one draft sent again, even reworded, carries one key; two drafts for one date carry two", async () => {
    await sendViaVendor(mail("draft-ready"));
    await sendViaVendor(mail("draft-ready", "reworded"));
    await sendViaVendor(mail("draft-ready", "the text body", "draft-2"));
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(2);
  });

  it("one draft told again under a changed mode or window carries a second key; the same pair, one", async () => {
    const { pairKeyOf } = await import("../../../src/lib/publish/settings/pair");
    const pair = { mode: "autopilot" as const, vetoHours: 24, publishTime: "09:00", timezone: "Europe/Dublin" };
    await sendViaVendor(mail("draft-ready", "the text body", `draft-1/${pairKeyOf(pair)}`));
    await sendViaVendor(mail("draft-ready", "reworded", `draft-1/${pairKeyOf({ ...pair })}`));
    await sendViaVendor(mail("draft-ready", "the text body", `draft-1/${pairKeyOf({ ...pair, vetoHours: 0 })}`));
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(2);
  });
});
