import type { CopyKey } from "@/lib/presentation/copy";
import type { FounderQuestion } from "@/lib/site-profile/knowledge/types";

/** Each question's own key; one no longer asked keeps its words, for an answer already given. */
export const QUESTION_COPY = {
  buyers: "setup.business.question.buyers",
  edge: "setup.business.question.edge",
  asked: "setup.business.question.asked",
  result: "business.question.result",
  wrong: "business.question.wrong",
  byline: "setup.business.question.byline",
} as const satisfies Record<FounderQuestion, CopyKey>;

/** The questions asked today, in the order they are asked. */
export const ASKED: readonly FounderQuestion[] = ["result", "wrong", "byline"];
