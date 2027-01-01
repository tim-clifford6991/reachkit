// A text's content words, in every supported language: what tells two topics apart. A leaf.
import { LANGUAGE_PACKS, languagePack } from "@/lib/locale/language";

// The English words every pack was read by, and each other supported language's function words
// beside them: a pack does not say which language a stored title or question is in.
const STOP = new Set([
  ..."a an and are as at be best but by can do does for from how i in is it my of on or our that the to top vs was we what when which who why will with you your".split(" "),
  ...LANGUAGE_PACKS.filter((pack) => pack.language !== "en").flatMap((pack) => [...pack.stopWords]),
]);

const ENGLISH = languagePack("en");

/** The content words of a text: what tells two topics apart. */
export function topicWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2 && !STOP.has(word))
      // "engines" is "engine", as "services" is "service" — the language pack's own plural, never a
      // cut "es" ("engin").
      .map(ENGLISH.stem)
  );
}
