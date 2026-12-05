// Archived: it pinned the nurture body's old wording, which the selling copy replaced.
import { describe, expect, it } from "vitest";
import { applyEnvFixture } from "../env-fixture";

describe("the nurture and win-back mails", () => {
  it("the nurture and win-back mails state the week's pages, as the Monday mail does", async () => {
    const week = new RegExp(`up to ${WEEK_PLAN.days} pages a week, new or updated`, "i");
    for (const mail of [await composeAnyKind("nurture"), await composeRetentionPreview("win-back")]) {
      expect(mail.text).toMatch(week);
      expect(mail.html).not.toContain("{weekPages}");
    }
  });
});
