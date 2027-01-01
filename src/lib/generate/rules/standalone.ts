// Whether a sentence stands on its own or leans on the one before it: what a repair may leave, and what a page may be grounded on.
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";

const tokens = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words of a text that say what it is about, stemmed: no function word. */
function contentWords(text: string, language: Language): Set<string> {
  const pack = languagePack(language);
  return new Set(tokens(text).filter((token) => !pack.stopWords.has(token)).map((token) => pack.stem(token)));
}

/** Whether a sentence opens on words that lean on the one before it, or sends the reader to things only that one names. */
export function opensOnBackReference(sentence: string, language: Language): boolean {
  const opening = tokens(sentence).join(" ");
  const pack = languagePack(language);
  return pack.pointsBack.test(sentence) || pack.backReferences.some((words) => opening === words || opening.startsWith(`${words} `));
}

/** Whether a section's first sentence leans on what came before: it opens on a back-reference, or shares no content
 *  word with its heading. A heading with no content word is not judged on the second. */
export function leansBack(heading: string, sentence: string, language: Language): boolean {
  const pack = languagePack(language);
  if (opensOnBackReference(sentence, language)) return true;
  const asked = contentWords(heading, language);
  return asked.size > 0 && ![...contentWords(sentence, language)].some((word) => pack.supports(word, asked));
}
