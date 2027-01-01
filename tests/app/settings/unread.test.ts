// A setting whose read failed is unread, so its card offers no save over the customer's own.
import { expect, it, vi } from "vitest";
import { fakeDb, site } from "../../market/changes/harness";
import { setSiteLocaleStore } from "../../stores";

const failing = vi.hoisted(() => ({ column: "" }));
const db = fakeDb();
const client = {
  from: (table: string) => {
    const query = (db.client as { from(name: string): { select(columns: string): unknown } }).from(table);
    const failed = { eq: () => failed, limit: async () => ({ data: null, error: { message: "timeout" } }) };
    return { ...query, select: (columns: string) => (table === "sites" && columns.startsWith(failing.column) ? failed : query.select(columns)) };
  },
};
vi.mock("@/lib/db", () => ({ dbAdmin: () => client, db: () => client }));

const { readLiveSettingsFacts } = await import("@/app/(account)/app/settings/store");
const { assembleSettings, readsLanded } = await import("@/app/(account)/app/settings/model");

it.each([["locale", "country, language"], ["writingVoice", "writing_voice"]] as const)("a failed read of %s offers no save and stores nothing", async (read, column) => {
  setSiteLocaleStore(null);
  db.seed("sites", [site({ country: "DE", language: "de", writing_voice: "guide" })]);
  const settings = async () => assembleSettings(await readLiveSettingsFacts({ siteId: "site-1", userId: "user-1", domain: "acme.test", timeZone: "UTC" } as Parameters<typeof readLiveSettingsFacts>[0]));
  failing.column = "none";
  const landed = readsLanded(await settings(), read);
  expect([landed.locale.current, landed.voice.writing]).toEqual(["DE/de", "guide"]);
  failing.column = column;
  const unread = await settings();
  expect(() => readsLanded(unread, read)).toThrow(read);
  expect(db.writes).toEqual([]);
});
