// §6.7 step 4: the selected searches as questions, in a mechanical form over each keyword. Nothing here changes which searches
// were selected, and one question stands for each.
//
// The forms are each language's own (SPEC §6): `src/lib/locale/language/` holds them.
import { languagePack } from "@/lib/locale/language";
import type { Language, Locale } from "@/lib/locale/locales";
import type { SelectedSearch } from "./select";

export interface Question {
  id: string; // stable within a scan; the matrix keys on it
  text: string; // the wording only
  search: SelectedSearch;
}

/** A search as the question its shape makes or already is; any other is left as buyers type it, since a mark on it makes no question.
 *  One opening with a yes-or-no verb stays as typed: "do to do list app" opens with one too. Absent, the language is English. */
export function templateQuestion(keyword: string, language: Language = "en"): string {
  const { question, title } = languagePack(language), typed = keyword.trim().replace(/\s+/g, " "), asked = question(typed);
  const opens = (words: string): boolean => new RegExp(`^(?:${words})(?![\\p{L}\\p{N}])`, "iu").test(typed);
  return asked.toLowerCase() !== `${typed.toLowerCase()}?` || (opens(title.asksStart) && !opens(title.asksYesNo)) ? asked : typed;
}

/** One question per selected search, in the selection's own order. */
export function templateQuestions(selected: readonly SelectedSearch[], locale?: Locale): Question[] {
  return selected.map((search) => ({ id: `q${search.rank}`, text: templateQuestion(search.keyword, locale?.language), search }));
}
