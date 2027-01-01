import type React from "react";
import { COUNTRIES, LANGUAGES, localeFromKey } from "@/lib/locale/locales";
import { fill, type Words } from "@/lib/presentation/copy/fill";

/** The options of a country `select`, for the keys given, in their order. */
export function LocaleOptions(p: { keys: readonly string[]; words: Words<"setup.locale.option"> }): React.JSX.Element {
  return (
    <>
      {p.keys.map((key) => {
        const pair = localeFromKey(key);
        return pair === null ? null : (
          <option key={key} value={key}>
            {fill(p.words["setup.locale.option"], { country: COUNTRIES[pair.country].location, language: LANGUAGES[pair.language].name })}
          </option>
        );
      })}
    </>
  );
}
