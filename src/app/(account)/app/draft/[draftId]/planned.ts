// SPEC §7 *This week and a page's screen* — the open update the committed plan holds for a live page, which How It's Doing names
// beside "Not moving", and the why of a rewrite around a changed fact. Stored rows only.
import { addressOf } from "@/lib/measure/page-reading";
import { copy } from "@/lib/presentation/copy";
import { whySentenceOf } from "../../calendar/card-lines";
import type { DraftTarget, LiveFacts } from "./model";
import { spare } from "../../_session/demo";

/** Its day and the plan's own reason; a failed read draws the plain next step. */
export async function plannedUpdateOf(siteId: string, url: string): Promise<LiveFacts["planned"]> {
  try {
    // Lazily: the opportunities barrel resolves `@/lib/db`, which the reserved account never reaches.
    const { committedWeek } = await import("@/lib/opportunities");
    const day = (await committedWeek(siteId)).days.find((each) => each.opportunity.type === "refresh_page" && addressOf(each.opportunity.targetRef) === addressOf(url));
    return day === undefined ? null : { on: day.date, reason: whySentenceOf(day.opportunity.planReason) };
  } catch (error) {
    return spare(null)(error);
  }
}

/** A fact rewrite's why: the sentence it was built around, cut at 25 words. */
export function rewriteWhy(target: DraftTarget, meta: unknown): DraftTarget {
  const said = (meta as { factRewrite?: { now?: unknown } } | null)?.factRewrite?.now;
  if (target.kind !== "target" || typeof said !== "string" || said.trim() === "") return target;
  const words = said.trim().split(/\s+/);
  const line = copy("calendar.reason.fact-changed", { new: words.length > 25 ? `${words.slice(0, 25).join(" ")}…` : words.join(" ") });
  return { ...target, why: { fit: null, rival: null, ...target.why, factRewrite: line } };
}
