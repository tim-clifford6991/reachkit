// SPEC §7: a page gains a listed link only where its own See also list has room.
import "../env";
import { expect, it } from "vitest";
import { linkPlan } from "@/lib/generate/link-plan";
import type { OwnLivePage } from "@/lib/opportunities/refresh";

const url = (slug: string) => `https://content.example.com/${slug}`;
const list = (count: number) => (count === 0 ? "" : `\n\nSee also:\n\n${Array.from({ length: count }, (_, i) => `- [Elsewhere ${i}](https://example.com/${i})`).join("\n")}`);
const page = (slug: string, listed: number, held: OwnLivePage["held"] = null) =>
  ({ url: url(slug), publishedAt: new Date("2026-12-01"), title: `Boiler ${slug}`, markdown: `## Boilers\n\nA boiler heats radiators and water.${list(listed)}`, held, row: { targetQuery: `boiler ${slug}`, evidence: {} } }) as unknown as OwnLivePage;
const sources = (pages: OwnLivePage[]) => linkPlan(pages, { at: new Date("2026-12-27"), language: "en", busy: new Map(), tried: new Set() }).map((each) => each.targetRef);

it("a page with a full list or none is never chosen, and its place in the run goes to no one", () => {
  expect(sources([page("costs", 5), page("repairs", 0)])).toEqual([]);
  expect(sources([page("costs", 5), page("repairs", 0), page("service", 4)])).toEqual([url("service")]);
});
