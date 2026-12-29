// A stored pass's tracked prompts as samples; it measures and buys nothing.
import type { PromptSample } from "@/lib/market/prompts/rate";
import type { PromptsSection } from "../report";

/** One stored section as samples: each answer beside its prompt's kind. An
 *  answer whose prompt has since left the stored set is left out. */
export function samplesOf(section: PromptsSection): PromptSample[] {
  const kinds = new Map(section.asked.map((prompt) => [prompt.id, prompt.kind]));
  const samples: PromptSample[] = [];
  for (const answer of section.answers) {
    const kind = kinds.get(answer.promptId);
    if (kind === undefined) continue;
    samples.push({
      promptId: answer.promptId,
      kind,
      named: answer.named,
      linked: answer.linked,
      ownUrls: answer.ownUrls,
      rivals: answer.rivals,
    });
  }
  return samples;
}
