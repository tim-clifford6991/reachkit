// SPEC §7 *A page for what is new in the market*: the searches a buyer of this business types because of an event, and whether it
// changes what they do. What its page is worth is the week's one judgement's to say.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import type { Locale } from "@/lib/locale/locales";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { namesAreReal } from "@/lib/market/questions/angle";
import type { Profile } from "@/lib/market/questions/profile";
import type { KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import type { HotEvent } from "./detect";

const ANGLE_SCHEMA = z.strictObject({
  changes: z.boolean(),
  angles: z.array(z.string()).max(3),
});

const TASK = [
  "`event` is something new in this business's market, as the publishers in `event.reports` reported it.",
  "`changes`: does it change what a buyer of `business.category` decides or does? True only where a buyer would now act differently.",
  "`angles`: two or three searches a buyer of this business would now type because of it, the best first, each joining the event to what this business sells and does: the question the buyer now asks, never the event's headline or a summary of the news.",
  "For a tax adviser and a new filing rule, one is 'what the filing deadline change means for small business tax returns'.",
  "Write names exactly as `event.name` and the reports write them, and name no product, model, version, figure or date they do not.",
  "Where no honest angle joins the event to what this business sells, give no angles.",
].join(" ");

/** Each angle the model gave, and whether it was kept or dropped for a name its sources lack. */
export interface AngleRead {
  search: string;
  why: "kept" | "fair" | "spare";
}

export interface HotAngle {
  search: string;
  /** Whether the event changes what a buyer decides or does. */
  changes: boolean;
  angles: AngleRead[];
}

/** Why an event gave no topic. */
export interface HotMiss {
  miss: "no_market" | "unmeasured" | "no_angles" | "fair";
  angles: AngleRead[];
}

/** The event's first angle for this business that names nothing its sources lack, as a topic the week's judgement ranks
 *  and titles with every other. A miss says why there is none. */
export async function angleFor(
  c: CostContext,
  a: { event: HotEvent; locale: Locale; market: MarketConclusion | null; profile: Profile | null; knowledge: KnowledgeDigest | null }
): Promise<HotAngle | HotMiss> {
  if (a.market === null && a.profile === null) return { miss: "no_market", angles: [] };
  const answer = await llm(c, {
    site: "generate.hot_angle",
    tier: "research",
    locale: a.locale,
    schema: ANGLE_SCHEMA,
    input: {
      task: TASK,
      event: { name: a.event.names, title: a.event.title, reports: a.event.claims.map((claim) => ({ publisher: claim.publisher, date: claim.publishedAt, quote: claim.quote })) },
      business: {
        category: a.market?.category ?? a.profile?.category ?? "",
        job: a.market?.job ?? a.profile?.job ?? null,
        buyer: a.market?.buyer ?? null,
        ...(a.knowledge == null ? {} : { knowledge: a.knowledge.map((passage) => passage.text) }),
      },
    },
  });
  if (answer.kind === "unmeasured") return { miss: "unmeasured", angles: [] };
  const sources = [a.event.event, a.event.title, ...a.event.claims.map((claim) => claim.quote)];
  const fair = (text: string): boolean => namesAreReal(text, { search: "", sources, ranks: [] });
  const given = [...new Set(answer.value.angles.map((angle) => angle.trim()).filter((angle) => angle !== ""))], search = given.find(fair);
  const angles = given.map((each): AngleRead => ({ search: each, why: each === search ? "kept" : fair(each) ? "spare" : "fair" }));
  return search === undefined ? { miss: given.length === 0 ? "no_angles" : "fair", angles } : { search, changes: answer.value.changes, angles };
}
