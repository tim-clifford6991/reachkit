// Every sentence that tells a customer how long a sign-in link lasts states `SIGNIN_LINK_TTL_H`.
import { describe, expect, it } from "vitest";
import { SIGNIN_LINK_TTL_H } from "../../../src/lib/config/constants";
import { COPY } from "../../../src/lib/presentation/copy";

/** Every span of time a sentence states, as it states it: "24 hours",
 *  "15 minutes", "a day" is not one of these and would need its own case. */
function durationsIn(sentence: string): string[] {
  return [...sentence.matchAll(/\b(\d+)\s*(minutes?|hours?|days?|h)\b/gi)].map((m) => `${m[1]} ${m[2]!.toLowerCase()}`);
}

describe("#1019 — what the customer is told is the lifetime Supabase enforces", () => {
  const hours = `${SIGNIN_LINK_TTL_H} hours`;

  it("the sign-in mail states SIGNIN_LINK_TTL_H hours, and no other span", () => {
    expect(durationsIn(COPY["mail.magicLink.body"])).toEqual([hours]);
  });

  it("the screen a dead link lands on states the same span, and no other", () => {
    expect(durationsIn(COPY["signin.link_dead"])).toEqual([hours]);
    const spans = Object.entries(COPY)
      .filter(([key]) => key.startsWith("signin."))
      .flatMap(([, sentence]) => durationsIn(sentence));
    expect(new Set(spans)).toEqual(new Set([hours]));
  });
});
