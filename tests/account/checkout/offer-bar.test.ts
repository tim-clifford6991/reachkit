// The phone offer bar is a second entry to checkout: it must post the card's own action, so its session is the card's.
import { describe, expect, it } from "vitest";
import { PriceCard, StartBar } from "../../../src/app/(public)/scan/[domain]/_modules/pricing";

describe("the phone offer bar", () => {
  it("starts the card's own checkout: every form on the card posts the one action, in every phase", () => {
    const action = async (): Promise<void> => undefined;
    const forms: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node === null || typeof node !== "object") return;
      // A phase's arms are a plain record of elements.
      if (!("props" in node)) return Object.values(node).forEach(walk);
      const el = node as { type: unknown; props: Record<string, unknown> };
      if (el.type === "form") forms.push(el.props.action);
      if (el.type === StartBar) walk(StartBar(el.props as Parameters<typeof StartBar>[0]));
      Object.values(el.props).forEach(walk);
    };
    walk(PriceCard({ startAction: action }));
    // Each phase's card Start and bar Start.
    expect(forms).toEqual(Array(4).fill(action));
  });
});
