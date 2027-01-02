// An answer in the page's words, so the browser is sent these lines and not the copy registry.
import { formatMailDay } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { questionOf, type Said } from "../_check/says";
import type { AnswerLines } from "./ask-leaf";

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
