// SPEC §6 (D66, D67) — a town stored under another country is never
// attached to the site's locale, so what the founder reads follows the
// country the site is measured in.
import { afterEach, describe, expect, it } from "vitest";
import { readStoredLocale } from "@/lib/locale/site";
import { setSiteLocaleStore } from "../stores";

const LONDON = { name: "London", location: "London,England,United Kingdom" };

function rows(row: { country: string; language: string; place: Record<string, unknown> }): void {
  setSiteLocaleStore({
    async read() {
      return { country: row.country, language: row.language, market: { area: { place: row.place, by: "founder", located: true } } };
    },
    async write() {},
  });
}

afterEach(() => setSiteLocaleStore(null));

describe("readStoredLocale attaches a town only in its own country", () => {
  it("drops a London looked up in the United Kingdom from a DE/de site", async () => {
    rows({ country: "DE", language: "de", place: LONDON });
    expect(await readStoredLocale("site-1")).toEqual({ country: "DE", language: "de" });
  });
});
