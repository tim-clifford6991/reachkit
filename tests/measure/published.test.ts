import { expect, it } from "vitest";
import { contentOf } from "@/lib/measure/published";

it("two live versions at one address are one page, the newest, on the tile and in Settings", () => {
  const version = (id: string, day: number) => ({ id, title: id, url: "https://blog.example.com/a", publishedAt: new Date(Date.UTC(2026, 7, day)) });
  const read = { pages: [version("old", 1), version("new", 2), { ...version("other", 1), url: null }], now: new Date(Date.UTC(2026, 7, 3)) };
  expect(contentOf(read)?.pages.map((page) => page.id)).toEqual(["new", "other"]);
});
