// The figures the plain-words lines state come from the constants that run the product, and each new line sits on its own arm.
import { describe, expect, it } from "vitest";
import { applyEnvFixture } from "../env-fixture";

applyEnvFixture();

const { PRICE_EUR_CENTS, RETENTION_MAIL } = await import("../../../src/lib/config/constants");
const { composeRetentionPreview } = await import("../preview/kinds");
const { buildCancellation } = await import("../../../src/lib/mail/templates/cancellation");
const { buildDraftReady } = await import("../../../src/lib/mail/templates/draft-ready");
const { buildFirstPage } = await import("../../../src/lib/mail/templates/first-page");
const { renderBlocksText } = await import("../../../src/lib/mail/blocks/text");
const { COPY } = await import("../../../src/lib/presentation/copy");

describe("each changed slot is filled by its template", () => {
  it("payment failed states the price, and win-back counts its days from the end of access", async () => {
    expect((await composeRetentionPreview("payment-failed")).text).toContain(`Your latest €${PRICE_EUR_CENTS / 100} payment`);
    expect((await composeRetentionPreview("win-back")).text).toContain(
      `Sent once, ${RETENTION_MAIL.winbackAfterAccessDays} days after your access ended.`
    );
  });

  it("no subject carries a model-written title", () => {
    const page = { title: "A title the model wrote", markdown: "Body." };
    const telling = { kind: "interval", copy: "mail.draftReady.autopilotWindow", publishesAt: new Date(), destination: null, stopAction: { token: "t" } };
    const draft = buildDraftReady({ telling: telling as never, publishesAt: "Tomorrow 07:00", page });
    const first = buildFirstPage({ leadId: "l", email: "a@b.c", domain: "example.com", pageTitle: page.title, markdown: "x", targetQuery: "q", volume: { kind: "unmeasured", reason: "not_attempted", at: new Date() } as never, rival: { kind: "unmeasured", reason: "not_attempted", at: new Date() } as never, pagesFound: 3 });
    for (const mail of [draft, first]) {
      const vars: Record<string, string> = "subjectVars" in mail ? (mail.subjectVars ?? {}) : {};
      expect(Object.values(vars).join(" ") + COPY[mail.subject]).not.toContain(page.title);
    }
  });
});

describe("the cancellation mail offers a way back while access runs on", () => {
  it("closes on the resume line", () => {
    const said = renderBlocksText(buildCancellation({ accessEndsOn: "2026-11-30", launchPrice: null, at: new Date() }).blocks).text;
    expect(said.endsWith(COPY["mail.cancellation.resume"].replace("{accessEndsOn}", "2026-11-30"))).toBe(true);
  });
});
