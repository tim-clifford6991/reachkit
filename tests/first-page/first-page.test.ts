// The free first page, whole: only the database, the ledger's rows, the network, the vendor and the model are stand-ins.
import "../generate/env";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CAPS, FREE_DAY_C } from "@/lib/config/constants";
import type { FirstPageInput, FirstPageSaved, FirstPageStage } from "@/lib/first-page";

const HOME = "https://muehlenbrot-beispiel.de/";
const CAKES = `${HOME}torten`;
const DISHES = Array.from({ length: 850 }, (_, i) => `<p>Brot Nummer ${i}, aus Roggen und Weizen, frisch aus dem Ofen für die ganze Familie und den Tag.</p>`).join("");
const MOST = "Die meisten Speisen machen wir auf Wunsch ohne Nüsse.";
const LAST = "Hochzeitstorten backen wir auch glutenfrei, ab 180 Euro für zwei Etagen.";
const SITE: Record<string, string> = {
  [HOME]: `<html lang="de"><head><title>Mühlenbrot</title><meta property="og:site_name" content="Mühlenbrot"></head><body><h1>Mühlenbrot, die Bäckerei in Ottersbach</h1><p>Wir backen das Brot für Ottersbach und die Dörfer, und das seit 1987 mit der Hand.</p><p>Sie finden uns in der Mühlgasse 4 in Ottersbach.</p><p>${MOST}</p><a href="/torten">Torten</a></body></html>`,
  [CAKES]: `<html lang="de"><head><title>Unsere Karte</title></head><body><h1>Unsere Karte</h1>${DISHES}<p>${LAST}</p></body></html>`,
};
/** What the writer makes of `MOST`: true of most dishes, said of one. */
const LEAP = "Auch unsere Hochzeitstorte ist auf Wunsch ohne Nüsse.";
/** Two of the site's statements joined, true and harmless. */
const JOINED = "Am besten rufen Sie uns an einem Werktag an.";
const HEADING = "Was bekommen Sie?";
const ORDER = "Wie bestellen Sie?";
const QUESTION = "Wer backt in Ottersbach eine glutenfreie Hochzeitstorte?";
const TITLE = "Glutenfreie Hochzeitstorten aus Ottersbach";
const asked = (question: string, title: string) => ({ need: "", question, title, facts: [{ url: HOME, words: LAST }] });
const ANSWERS: Record<string, unknown> = {
  "first-page_read": {
    business: { name: "Mühlenbrot", category: "Bäckerei", sells: ["Brot", "Torten"], town: "Ottersbach", country: "DE", competitors: ["Backhaus Nord"], tone: "Freundlich, als wir" },
    questions: [
      asked("Lohnt sich eine glutenfreie Hochzeitstorte?", "Glutenfrei feiern"),
      asked("Welche Bäckerei gibt es in Ottersbach?", "Bäckerei in Ottersbach"),
      { ...asked("Wer liefert Brot nach Ottersbach?", "Brot für Ottersbach"), facts: [{ url: HOME, words: "Wir liefern jeden Morgen." }] },
      asked("Wer liefert glutenfreies Konditoreihandwerk für Feierlichkeiten?", "Konditoreileistungen glutenfrei"),
      { ...asked("Wo gibt es in Ottersbach Frühstück ohne Nüsse?", "Frühstück ohne Nüsse"), facts: [{ url: HOME, words: MOST }] },
      asked("Wer backt eine Torte für zwei Etagen?", "Torten mit Etagen"),
    ],
  },
  "first-page_judge": {
    verdicts: ["advice", ...Array(5).fill("one_to_choose")].map((best, index) => ({
      index, best, met: index === 4 ? "partly" : "fully", page: index === 1 ? HOME : null, lasts: true, sameAs: null, asked: index === 3 ? "sometimes" : index === 5 ? "rarely" : "often",
      ask: index === 3 ? QUESTION : "", title: index === 3 ? TITLE : "",
    })),
  },
  "first-page_names": { names: ["Konditorei Tann", "Erfunden"] },
  "first-page_write": {
    slug: "torten", description: "Mühlenbrot in Ottersbach backt Hochzeitstorten auch glutenfrei, ab 180 Euro für zwei Etagen. Kommen Sie in der Mühlgasse 4 vorbei.",
    answer: "Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten. Zwei Etagen kosten ab 180 Euro.",
    takeaways: [`Sie finden uns in der [Mühlgasse 4](${HOME}).`, `Wir backen seit 1987 [mit der Hand](${HOME}).`],
    sections: [{ key: "what", heading: HEADING, body: `${JOINED} Eine Hochzeitstorte mit zwei Etagen gibt es bei uns [auch glutenfrei](${CAKES}). Der Preis beginnt bei 180 Euro. ${LEAP} ${MOST}` }, { key: "visit", heading: ORDER, body: "Eine Torte bestellen Sie bei uns in der Mühlgasse 4." }],
    closing: `Besuchen Sie uns [in der Mühlgasse](${HOME}).`, faq: [], updated: "",
    first: { facts: [{ says: "Der Preis beginnt bei 180 Euro.", words: LAST, url: HOME }, { says: "Wir liefern überall hin.", words: "Wir liefern jeden Morgen.", url: HOME }], missing: ["Wie lange vorher man bestellt"] },
  },
};

/** Judges as its instructions say: the one claim made of a cake rests on a passage about most dishes, and a question claims nothing. */
const checked = (sent: string) => ({
  claims: (JSON.parse(sent.slice(sent.indexOf("{"), sent.lastIndexOf("}") + 1)) as { sentences: { index: number; sentence: string }[] }).sentences.map(({ index, sentence }) =>
    ({ index, states: "", about: "", basis: sentence === LEAP || sentence === JOINED ? "wider" : world.unknown.some((words) => sentence.startsWith(words)) ? "none" : sentence === HEADING || sentence === ORDER ? "no_claim" : "same", misleads: sentence === LEAP })
  ),
});

const world = vi.hoisted(() => ({ calls: [] as string[], down: new Set<string>(), unknown: [] as string[], mends: true, slow: false, free: 0, cents: 0, ledger: new Map<string, unknown>(), online: true, prompts: {} as Record<string, { system: string; user: string }> }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      create: async (request: { system: string; messages: { content: string }[]; tools: { name: string }[] }) => {
        const name = request.tools[0]!.name, sent = request.messages[0]!.content, fixing = sent.includes(`"fix":`);
        world.calls.push(name);
        world.prompts[name] = { system: request.system, user: sent };
        if (world.slow && name === "first-page_check") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
        if (world.down.has(name) || (fixing && world.down.has("fix"))) throw new Error("unavailable");
        return { content: [{ type: "tool_use", input: name === "first-page_check" ? checked(sent) : fixing && world.mends ? JSON.parse(JSON.stringify(ANSWERS[name]).replace(`${LEAP} `, "")) : ANSWERS[name] }], stop_reason: "tool_use", usage: { input_tokens: 12_000, output_tokens: 1500 } };
      },
    };
  },
}));
vi.mock("@/lib/vendors/dataforseo", async (original) => ({
  ...(await original<object>()),
  llmScraper: async () => {
    world.calls.push("chatgpt");
    return { kind: "measured", value: { answered: true, text: "Fragen Sie die Konditorei Tann.", citedDomains: [] }, at: new Date() };
  },
}));
vi.mock("@/lib/egress/safe-fetch", async (original) => ({
  ...(await original<object>()),
  safeFetch: async (url: string) => {
    const html = world.online ? SITE[url] : undefined;
    return html === undefined ? { ok: false, reason: "timeout", url, readAt: new Date() } : { ok: true, status: 200, url, html, bytes: html.length, readAt: new Date(), headers: { "content-type": "text/html" } };
  },
}));
vi.mock("@/lib/db", () => {
  const rows = { select: () => rows, eq: () => rows, limit: async () => ({ data: [{ cost_cents: world.cents, site_id: null }], error: null }) };
  return { dbAdmin: () => ({ rpc: async () => ({ data: world.free, error: null }), from: () => rows }) };
});
vi.mock("../../src/lib/costs/cache", () => ({
  readCache: async (a: { source: string; cacheKey: string; freshnessDays: number }) => {
    const payload = a.freshnessDays > 0 ? world.ledger.get(`${a.source}|${a.cacheKey}`) : undefined;
    return payload === undefined || (payload as { parseOutcome?: string }).parseOutcome === "unavailable" ? null : { payload, storedAt: new Date() };
  },
}));
vi.mock("../../src/lib/costs/ledger", () => ({
  writeFetchRow: async (row: { source: string; cacheKey: string; costCents: number; payload: unknown }) => {
    world.cents += row.costCents;
    world.ledger.set(`${row.source}|${row.cacheKey}`, stored(row.payload));
  },
}));

/** As a jsonb column hands it back: each object's keys by length, then by letter. */
const stored = <T,>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, each: unknown) =>
    typeof each !== "object" || each === null || Array.isArray(each) ? each : Object.fromEntries(Object.entries(each).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)))
  ) as T;

const { firstPage } = await import("@/lib/first-page");
let saved: FirstPageSaved | null;
let stages: FirstPageStage[];
const run = (a: Partial<FirstPageInput> = {}) =>
  firstPage({ scanId: "row", website: "muehlenbrot-beispiel.de", upTo: "page", saved, save: async (kept) => void (saved = stored(kept)), onStage: async (stage) => void stages.push(stage), ...a });

beforeEach(() => {
  Object.assign(world, { calls: [], free: 0, cents: 0, online: true, prompts: {}, unknown: [], mends: true, slow: false });
  vi.restoreAllMocks();
  world.down.clear();
  world.ledger.clear();
  saved = null;
  stages = [];
});

describe("the free first page", () => {
  it("writes the one question that asks for a business and no page answers, from the end of a long menu", async () => {
    const result = await run();
    if (result.kind !== "page") throw new Error(JSON.stringify(result));
    const { page } = result;
    expect(page).toMatchObject({ question: QUESTION, title: TITLE, nextQuestions: ["Wer backt eine Torte für zwei Etagen?"], business: { language: "de", town: "Ottersbach", competitors: [] }, chatgpt: { names: ["Konditorei Tann"], namesBusiness: false }, missing: { show: false } });
    // The passage is found on the page that holds it, whatever address the model gave.
    expect(page.facts).toEqual([{ text: LAST, url: CAKES }]);
    expect(page.bodyMarkdown).toContain("180 Euro");
    // Every call as its tokens bill it: four of the sonnet tier, two writes and one reading of names.
    expect(world.cents).toBeCloseTo(4 * 3.9 + 2 * 7.8 + 1.95);
    // Most is not each: the sentence that made it so was put right, and the one that keeps to it stays.
    expect(page.bodyMarkdown).not.toContain(LEAP);
    expect(page.bodyMarkdown).toContain(MOST);
    // A question claims nothing, and true statements joined mislead nobody.
    expect(page.bodyMarkdown).toContain(HEADING);
    expect(page.bodyMarkdown).toContain(JOINED);
    expect(world.prompts["first-page_write"]!.user).toContain(LAST);
    expect(world.prompts["first-page_read"]!.system).not.toContain("Mühlgasse");
    expect(stages.map((stage) => ("done" in stage ? stage.done : stage.at)).filter((stage) => stage !== "asked")).toEqual(["reading", "reading", "read", "question", "written", "checked"]);
  });

  it("never returns a page its claims check did not judge, and a retry buys nothing twice", async () => {
    world.down.add("first-page_check");
    expect(await run()).toMatchObject({ kind: "failed", reason: "no_answer", retry: "now" });
    world.down.clear();
    world.calls = [];
    expect((await run()).kind).toBe("page");
    // The second write is the fix the check asked for, never the page again.
    expect(world.calls).toEqual(["first-page_check", "first-page_write", "first-page_check"]);
    world.calls = [];
    expect((await run()).kind).toBe("page");
    expect(world.calls).toEqual([]);
  });

  it("leaves out what still goes too far after its one fix, and gives no page only where the answer does", async () => {
    const left = async (unknown: string[], fixAnswers = true) => {
      Object.assign(world, { mends: false, unknown, cents: 0 });
      world.ledger.clear();
      saved = null;
      if (fixAnswers) world.down.clear();
      else world.down.add("fix");
      const result = await run();
      return result.kind === "page" ? result.page : result;
    };
    const kept = await left([]);
    expect(kept).toMatchObject({ bodyMarkdown: expect.not.stringContaining(LEAP) });
    for (const words of [HEADING, JOINED, MOST, "180 Euro"]) expect(kept).toMatchObject({ bodyMarkdown: expect.stringContaining(words) });
    expect(await left([], false)).toEqual({ ...kept, chatgpt: expect.anything(), cents: expect.anything(), writtenAt: expect.anything(), draft: expect.anything() });
    // A description that goes too far is the answer's own words instead.
    expect(await left(["Kommen Sie in der Mühlgasse"])).toMatchObject({ description: "Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten. Zwei Etagen kosten ab 180 Euro." });
    // A heading that does takes its section with it, and the page needs one of them.
    const headed = await left([ORDER]);
    for (const gone of [ORDER, "Eine Torte bestellen"]) expect(headed).toMatchObject({ bodyMarkdown: expect.not.stringContaining(gone) });
    expect(headed).toMatchObject({ bodyMarkdown: expect.stringContaining("Besuchen Sie uns") });
    for (const needed of [["Ja, wir von Mühlenbrot"], [HEADING, ORDER]]) expect(await left(needed)).toMatchObject({ kind: "failed", reason: "stopped_by_check" });
    // A fix that was lost, or that there was no time for, is asked again.
    expect(await left([HEADING, ORDER], false)).toMatchObject({ reason: "no_answer", retry: "now" });
    world.slow = true;
    expect(await left([HEADING, ORDER])).toMatchObject({ reason: "no_answer", retry: "now" });
  });

  it("stops at the page's own 45 cents and at the day's free budget, and says which", async () => {
    world.cents = CAPS.FIRST_PAGE_C - 1;
    expect(await run()).toMatchObject({ reason: "page_budget_used", retry: "no" });
    Object.assign(world, { cents: 0, free: FREE_DAY_C });
    expect(await run()).toMatchObject({ reason: "day_budget_used", retry: "tomorrow" });
    expect(world.calls).toEqual([]);
  });

  it("writes from the visitor's own words where the website cannot be read", async () => {
    world.online = false;
    expect(await run()).toMatchObject({ reason: "site_unreadable", cents: 0 });
    expect(await run({ sentence: "町の小さなパン屋です。毎朝焼いています。" })).toMatchObject({ reason: "site_unreadable", cents: 0 });
    const result = await run({ sentence: `Mühlenbrot ist eine Bäckerei in Ottersbach, Mühlgasse 4, und wir backen seit 1987 mit der Hand. ${LAST}` });
    expect(result).toMatchObject({ kind: "page", page: { question: QUESTION, facts: [{ text: LAST, url: null }] } });
  });
});
