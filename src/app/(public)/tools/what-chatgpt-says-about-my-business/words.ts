// An answer in the page's words, so the browser is sent these lines and not the copy registry.
import { formatMailDay } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { isExample } from "@/lib/free-page/example";
import { questionOf, type Said } from "../_check/says";
import { EXAMPLE_SAID } from "../_check/example";
import type { AnswerLines, Asked } from "./ask-leaf";

const REFUSED = { limit: "tools.problem.limit", full: "tools.says.full", failed: "tools.says.failed" } as const;
export const refusedLine = (why: keyof typeof REFUSED): string => copy(REFUSED[why]);

export function wordsOf(said: Said): AnswerLines {
  const { business } = said;
  return {
    heading: copy("tools.says.result", { business }),
    verdict: said.known ? copy("tools.says.known") : copy("tools.says.unknown", { business }),
    asked: copy("tools.says.asked", { question: questionOf(said) }),
    text: said.text,
    sources: said.sources.length === 0 ? null : copy("tools.says.sources", { sites: said.sources.join(", ") }),
    dated: copy("tools.says.dated", { day: formatMailDay(said.askedOn) }),
  };
}

const TYPED = { business: EXAMPLE_SAID.business, town: EXAMPLE_SAID.town, website: EXAMPLE_SAID.sources[0]! };
const UNKNOWN: Said = { ...EXAMPLE_SAID, text: `I couldn’t find a business called ${EXAMPLE_SAID.business} in ${EXAMPLE_SAID.town}. Check the spelling, or look for it on Google Maps.`, sources: [], known: false };

/** Invented answers to a press, for the layout gate and the owner's eye. Never answered in production. */
const STATES: Readonly<Record<string, () => Asked>> = {
  known: () => ({ typed: TYPED, site: TYPED.website, answer: wordsOf(EXAMPLE_SAID) }),
  unknown: () => ({ typed: { ...TYPED, website: "" }, answer: wordsOf(UNKNOWN) }),
  full: () => ({ typed: TYPED, site: TYPED.website, refused: refusedLine("full") }),
  failed: () => ({ typed: TYPED, site: TYPED.website, refused: refusedLine("failed") }),
  wrong: () => ({ typed: { ...TYPED, town: "?" }, wrong: { field: "town", line: copy("tools.says.town.wrong") } }),
};

export const exampleAsked = (asked: unknown): Asked => (isExample(asked) ? (STATES[String(asked)]?.() ?? {}) : {});
