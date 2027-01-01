// The writer states each fact under the id it was handed, and code puts the address in its place.
import "../env";
import { describe, expect, it, vi } from "vitest";
import { TEMPLATES } from "../../../src/lib/generate/templates";
import { AT, fakeCost, pack, pageParts } from "../fixtures";

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));
const { writePage } = await import("../../../src/lib/generate/pipeline/write");

const claim = (product: string, passage: string) => ({ url: `https://${product}/pricing`, title: product, readAt: AT.toISOString(), passage, kind: "rival_pricing" as const, product, plan: null });
const claims = [claim("fleetfoot.example", "Repairs from £85."), claim("trailmax.example", "Starter £40."), claim("trailmax.example", "Team £95.")];
const held = pack({ type: "listicle", claims, products: ["fleetfoot.example", "trailmax.example"].map((domain) => ({ domain, pages: [`https://${domain}/pricing`] })) });
const write = async (body: string) => {
  const parts = pageParts();
  llmMock.mockResolvedValue({ kind: "measured", value: { ...parts, sections: [{ ...parts.sections[0]!, body }] }, at: AT });
  const written = await writePage(fakeCost(), { template: TEMPLATES.listicle, pack: held, length: { floor: 900, ceiling: 1400 } });
  return written.kind === "measured" ? written.value.sections[0]!.body : null;
};

describe("a fact is linked by its id", () => {
  it.each([
    ["one id", "It costs [from £85](c1).", "It costs [from £85](https://fleetfoot.example/pricing)."],
    ["several, the first known", "It costs [from £40](c9, c2).", "It costs [from £40](https://trailmax.example/pricing)."],
    ["one of the business's own", "We have [25 seats](f1).", `We have [25 seats](${held.facts[0]!.url}).`],
    ["none it was handed", "It costs [from £85](c9).", "It costs from £85."],
    ["a label beside the words", "It costs £85 (c1).", "It costs £85."],
    ["an address", "It costs [from £85](https://fleetfoot.example/pricing).", "It costs [from £85](https://fleetfoot.example/pricing)."],
  ])("%s", async (_, body, laid) => {
    expect(await write(body)).toBe(laid);
  });
});
