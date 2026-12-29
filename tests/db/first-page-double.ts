// Stands in for the paid writer in the database suite: each website's name says how its page ends.
import { expect } from "vitest";
import type { FirstPageInput, FirstPageResult } from "@/lib/first-page";

interface Seen {
  written: string[];
  told: string[][];
  read: string[];
  opens: Set<string>;
  during: (() => Promise<unknown>)[];
}

export const firstPageDouble = ({ written, told, read, opens, during }: Seen) => ({
  firstPage: async (a: FirstPageInput): Promise<FirstPageResult> => {
    if (a.sentence !== undefined) told.push([a.scanId, a.sentence]);
    else if (a.upTo === "page") read.push(a.website);
    if (a.sentence?.startsWith("Nothing")) return { kind: "failed", reason: "stopped_by_check", why: "", retry: "no", cents: 9 };
    await during.pop()?.();
    if (opens.has(a.website) && a.upTo === "read") return (await a.save({ version: 1 }), { kind: "read", pages: 3 });
    if (a.sentence === undefined && a.website.startsWith("covered")) return (await a.save({ version: 1, site: "read" }), { kind: "failed", reason: "no_question", why: "", retry: "no", cents: 19 });
    if (a.website.startsWith("covered")) expect(a.saved).toMatchObject({ site: "read" });
    if (a.sentence === undefined && a.website.startsWith("unreadable") && !opens.has(a.website)) return { kind: "failed", reason: "site_unreadable", why: "", retry: "no", cents: 0 };
    if (a.upTo === "question") return { kind: "question", question: "Best?", nextQuestions: ["Other?"], options: ["Best?", "Other?"], business: {} as never, cents: 5 };
    if (a.pick !== undefined) told.push([a.scanId, a.pick]);
    written.push(a.website);
    if (a.website.startsWith("broken")) throw new Error("one half failed while the other still buys");
    await a.save({ version: 1 });
    await a.onStage({ done: "written" });
    const title = `Cakes from ${a.website}`, question = a.sentence === undefined ? `Who bakes for ${a.website}?` : `Who sells: ${a.sentence}`;
    return {
      kind: "page",
      page: {
        question, nextQuestions: [], chatgpt: null, title, description: "", bodyMarkdown: "We bake.", facts: [], missing: { show: false, texts: [] }, cents: 20, writtenAt: new Date().toISOString(),
        business: { name: "Bakery", domain: a.website, country: "GB", language: "en", town: null, category: "bakery", sells: [], competitors: [], tone: null },
        draft: { title, body_md: "We bake.", meta: {}, grounded_fact: null, claim_check: null, rule_failures: [], hard_rules_passed: true },
      },
    };
  },
});
