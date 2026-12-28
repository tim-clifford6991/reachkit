import type { CopyKey } from "@/lib/presentation/copy";
import type { FounderQuestion } from "@/lib/site-profile/knowledge/types";

/** The five questions' own keys. */
export const QUESTION_COPY = {
  buyers: "setup.business.question.buyers",
  edge: "setup.business.question.edge",
  asked: "setup.business.question.asked",
  result: "setup.business.question.result",
  byline: "setup.business.question.byline",
} as const satisfies Record<FounderQuestion, CopyKey>;
