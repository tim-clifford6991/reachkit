// What a search is for, and which searches drift off the business.
import { describe, expect, it } from "vitest";
import type { Profile } from "../../../src/lib/market/questions/profile.ts";
import { classifyIntent, passesRelevanceGuard } from "../../../src/lib/market/questions/select.ts";

/** A user-onboarding SaaS — BUILD §6.7's own worked example, whose seed-drift
 *  case ("employee onboarding checklist HR") the relevance guard must kill. */
const PROFILE: Profile = {
  category: "user onboarding software",
  job: "onboard new users",
  offeringType: "saas",
  audienceTerms: ["product teams", "saas companies"],
  namedRivals: ["appcues", "userpilot"],
  vocabulary: ["onboarding", "product tour", "in-app guidance", "walkthrough", "adoption"],
  brandTokens: ["acme"],
};

describe("classifyIntent — the four shapes BUILD §6.7 names, plus the own-brand drop", () => {
  it("a product name that is only the category's words does not drop the market (stripe.com's stored profile, issue 1423)", () => {
    const stripe: Profile = {
      ...PROFILE,
      category: "payment processing platform",
      offeringType: "saas",
      vocabulary: ["payment gateway", "billing and subscriptions"],
      brandTokens: ["Stripe", "Payments", "Terminal", "Connect", "Billing", "Radar"],
    };
    expect(classifyIntent("payment gateway", stripe)).toBe("informational");
    expect(classifyIntent("payment processing platform", stripe)).toBe("solution");
    expect(classifyIntent("subscription billing software", stripe)).toBe("solution");
    expect(classifyIntent("stripe payments", stripe)).toBe("own_brand");
    expect(classifyIntent("stripe radar", stripe)).toBe("own_brand");
  });
});

describe("passesRelevanceGuard — BUILD §6.7's seed-drift kill", () => {
  it("kills BUILD's own worked example: 'employee onboarding checklist HR' dies for a user-onboarding SaaS", () => {
    expect(passesRelevanceGuard("employee onboarding checklist hr", PROFILE)).toBe(false);
  });
});
