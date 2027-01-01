// A page's kind and type, as the calendar says them.
import type { CopyPartition } from "../registry.ts";

export const REVIEW_COPY = Object.freeze({
  "review.page.new": "New · {type}",
  "review.page.update": "Update",
  "review.page.listicle": "comparison",
  "review.page.how_to": "how-to",
  "review.page.documentation": "explainer",
  "review.page.research": "research",
  "review.page.qa": "Q&A",
  "review.page.insights": "current insights",
  "review.page.offering": "service or product page",
}) satisfies CopyPartition;
