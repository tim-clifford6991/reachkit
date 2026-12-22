// The closed set of model tiers: each binds a vendor model id, a price and the wall clock its call may hold.
import { env } from "@/lib/config/env";
import { INFERENCE_PRICE_BOOK, INFERENCE_SITE_TIMEOUT_MS, INFERENCE_TIMEOUT_MS } from "@/lib/config/constants";

export type Tier = "haiku" | "sonnet" | "writer" | "research";

/** Not exported: a caller reaches a model id only through `tierBinding()`. */
const TIER_MODEL_IDS: Readonly<Record<Tier, string>> = Object.freeze({
  haiku: "claude-haiku-4-5",
  // Market inference, rivals, terms, searches and business fit: the one
  // judgement tier, sent the fixed request with thinking off (`FIXED_REQUEST`).
  sonnet: "claude-sonnet-5",
  // The page and its fix (SPEC §0 *Strongest models*). Opus 5.5 refuses a
  // sampling parameter and always thinks — `FIXED_REQUEST`, `TIER_EFFORT`.
  writer: "claude-opus-5-5",
  // The research step's claims reading of outside pages (SPEC §0 *Strongest models*): on the cited pages it quoted 2% off
  // its page against Haiku 4.5's 13%, and answered inside its 20 s at p95. It thinks only between tools (`TIER_THINKING`).
  research: "claude-sonnet-5-5",
});

/** The effort a tier's model is asked for, where it cannot turn thinking off:
 *  Opus 5.5 answers `thinking: disabled` with a 400, so the writer sends
 *  `low` instead, the setting its pages were measured at. */
const TIER_EFFORT: Readonly<Partial<Record<Tier, "low">>> = Object.freeze({ writer: "low" });

/** The tiers whose model refuses a sampling parameter and runs adaptive
 *  thinking when the request does not say otherwise (Sonnet 5). `llm()`
 *  sends such a tier no temperature and turns thinking off: the call's
 *  `max_tokens` and its clock are sized for the answer, and thinking would
 *  spend both. */
const FIXED_REQUEST: ReadonlySet<Tier> = new Set<Tier>(["sonnet", "writer", "research"]);

/** The thinking a tier's model is sent in place of turning it off: Sonnet 5.5 refuses `disabled` and, left to think,
 *  spends its output cap on it, so the research tier sends `between_tools`, the setting its reading was measured at.
 *  The SDK's types predate `between_tools`, so `index.ts` casts it; the API documents it as Sonnet 5.5's lowest. */
const TIER_THINKING: Readonly<Partial<Record<Tier, "between_tools">>> = Object.freeze({ research: "between_tools" });

/** The tiers whose model answers a forced tool call with a 400 (Opus 5.5 and Sonnet 5.5, per the vendor's tool-use docs), so
 *  the model chooses whether to call the answer tool; every other tier is forced to call it, so its answer always parses. */
const CHOOSES_TOOL: ReadonlySet<Tier> = new Set<Tier>(["writer", "research"]);

export interface TierBinding {
  tier: Tier;
  modelId: string;
  apiKey: string;
  timeoutMs: number;
  /** No temperature is sent and thinking is turned off (`FIXED_REQUEST`), unless an effort is set. */
  fixedRequest: boolean;
  /** Sent as `output_config.effort`, in place of turning thinking off (`TIER_EFFORT`). */
  effort?: "low";
  /** Sent as `thinking.type`, in place of turning thinking off (`TIER_THINKING`). */
  thinking?: "between_tools";
  /** The answer tool is forced (`tool_choice: tool`) rather than offered (`CHOOSES_TOOL`). */
  forcesTool: boolean;
  inCentsPerM: number;
  outCentsPerM: number;
}

/** The one place a tier's model id, credential, price and timeout are
 *  assembled. `llm()` (`index.ts`) calls this once per invocation and
 *  reads nothing else to build the request — no caller-supplied field
 *  can substitute for any member this function returns. */
export function tierBinding(tier: Tier, site?: keyof typeof INFERENCE_SITE_TIMEOUT_MS): TierBinding {
  const priceBook = INFERENCE_PRICE_BOOK[tier];
  return Object.freeze({
    tier,
    modelId: TIER_MODEL_IDS[tier],
    apiKey: env.ANTHROPIC_API_KEY,
    timeoutMs: (site === undefined ? undefined : INFERENCE_SITE_TIMEOUT_MS[site]) ?? INFERENCE_TIMEOUT_MS[tier],
    fixedRequest: FIXED_REQUEST.has(tier),
    ...(TIER_EFFORT[tier] === undefined ? {} : { effort: TIER_EFFORT[tier] }),
    ...(TIER_THINKING[tier] === undefined ? {} : { thinking: TIER_THINKING[tier] }),
    forcesTool: !CHOOSES_TOOL.has(tier),
    inCentsPerM: priceBook.inCentsPerM,
    outCentsPerM: priceBook.outCentsPerM,
  });
}

/** BP-005's own stated formula ("computed at the call site … not here"),
 *  applied at BP-009's call site — this file, not `constants.ts` (rule
 *  2.5). */
export function costCentsFor(tier: Tier, tokensIn: number, tokensOut: number): number {
  const { inCentsPerM, outCentsPerM } = INFERENCE_PRICE_BOOK[tier];
  return (tokensIn / 1_000_000) * inCentsPerM + (tokensOut / 1_000_000) * outCentsPerM;
}
