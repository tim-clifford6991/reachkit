// src/lib/presentation/engine-label.ts — the measured engines as a reader is told them. Total, so a new engine is a compile error here.
import type { BATTERY_ENGINES } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";

export const ENGINE_LABEL = Object.freeze({
  ai_overview: "ai-answers.engine.ai-overview",
  ai_mode: "ai-answers.engine.ai-mode",
  chatgpt: "ai-answers.engine.chatgpt",
} as const satisfies Record<(typeof BATTERY_ENGINES)[number], CopyKey>);
