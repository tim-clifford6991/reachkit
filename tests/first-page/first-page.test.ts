// The free first page, whole: only the database, the ledger's rows, the network, the vendor and the model are stand-ins.
import "../generate/env";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CAPS, FREE_DAY_C } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { FirstPageInput, FirstPageSaved, FirstPageStage } from "@/lib/first-page";
import { stepsAt } from "@/app/_poll/paced";

const HOME = "https://muehlenbrot-beispiel.de/";
const CAKES = `${HOME}torten`;
const DISHES = Array.from({ length: 850 }, (_, i) => `<p>Brot Nummer ${i}, aus Roggen und Weizen, frisch aus dem Ofen für die ganze Familie und den Tag.</p>`).join("");
const MOST = "Die meisten Speisen machen wir auf Wunsch ohne Nüsse.";
const CHECKED = "Geprüfter Betrieb der Bäckerinnung Tannbach.";
const LAST = "Hochzeitstorten backen wir auch glutenfrei, ab 180 Euro für zwei Etagen.";
const SITE: Record<string, string> = {
  [HOME]: `<html lang="de"><head><title>Mühlenbrot</title><meta property="og:site_name" content="Mühlenbrot"></head><body><h1>Mühlenbrot, die Bäckerei in Ottersbach</h1><p>Wir backen das Brot für Ottersbach und die Dörfer, und das seit 1987 mit der Hand.</p><p>Sie finden uns in der Mühlgasse 4 in Ottersbach.</p><p>${MOST}</p><p>${CHECKED}</p><a href="/torten">Torten</a></body></html>`,
  [CAKES]: `<html lang="de"><head><title>Unsere Karte</title></head><body><h1>Unsere Karte</h1>${DISHES}<p>${LAST}</p></body></html>`,
};
/** What the writer makes of `MOST`: true of most dishes, said of one. */
const LEAP = "Auch unsere Hochzeitstorte ist auf Wunsch ohne Nüsse.";
/** Two of the site's statements joined, true and harmless. */
const JOINED = "Am besten rufen Sie uns an einem Werktag an.";
const HEADING = "Was bekommen Sie?";
const ORDER = "Wie bestellen Sie?";
/** What it says hangs on the sentence before it. */
const BOTH = "Beides ist für Allergiker geeignet.";
const QUESTION = "Wer backt in Ottersbach eine glutenfreie Hochzeitstorte?";
const ANSWER = "Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten. Zwei Etagen kosten ab 180 Euro.";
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
      asked("Wer pflegt Hunde in Ottersbach?", "Hundepflege in Ottersbach"),
      asked("Wo bekomme ich Kuchen ohne Nüsse?", "Kuchen ohne Nüsse"),
    ],
    proof: [{ url: CAKES, words: "Sieger im Brottest." }, { url: CAKES, words: CHECKED.slice(2) }, { url: CAKES, words: CHECKED }],
  },
  "first-page_judge": {
    verdicts: ["advice", ...Array(7).fill("one_to_choose")].map((best, index) => ({
      index, best, met: index === 4 ? "partly" : "fully", page: index === 1 ? 0 : null, about: "", is: index === 1 ? "this_need" : "passing", lasts: "always", sameAs: null, whose: index === 6 ? "other" : "business", askFirst: index === 7, asked: index === 3 ? "sometimes" : index === 5 ? "rarely" : "often",
      ask: index === 3 ? QUESTION : "", title: index === 3 ? TITLE : "",
    })),
    proof: { passage_1: "business" },
  },
  "first-page_names": { names: ["Konditorei Tann", "Erfunden"] },
  "first-page_write": {
    slug: "torten", description: "Mühlenbrot in Ottersbach backt Hochzeitstorten auch glutenfrei, ab 180 Euro für zwei Etagen. Kommen Sie in der Mühlgasse 4 vorbei.",
    answer: ANSWER,
    takeaways: [`Sie finden uns in der [Mühlgasse 4](${HOME}).`, `Wir backen seit 1987 [mit der Hand](${HOME}).`],
    sections: [{ key: "what", heading: HEADING, body: `${JOINED} Eine Hochzeitstorte mit zwei Etagen gibt es bei uns [auch glutenfrei](${CAKES}). Der Preis beginnt bei 180 Euro. ${LEAP}\n\n${MOST}` }, { key: "visit", heading: ORDER, body: "Eine Torte bestellen Sie bei uns in der Mühlgasse 4." }],
    closing: `Besuchen Sie uns [in der Mühlgasse](${HOME}).`, faq: [], updated: "",
    first: { facts: [{ says: "Der Preis beginnt bei 180 Euro.", words: LAST, url: HOME }, { says: "Wir liefern überall hin.", words: "Wir liefern jeden Morgen.", url: HOME }], missing: ["Wie lange vorher man bestellt"] },
  },
};

type Sent = { question: string; answer: string; sentences: { index: number; sentence: string; under: string }[] };
const sentIn = (sent: string) => JSON.parse(sent.slice(sent.indexOf("{"), sent.lastIndexOf("}") + 1)) as Sent;
const FINE = { states: "", about: "", basis: "same", misled: "nothing" };
/** Judges as its instructions say: the one claim made of a cake rests on a passage about most dishes, and a question claims nothing. */
const checked = (sent: string) => ({
  whole: { ...FINE, ...world.whole },
  claims: sentIn(sent).sentences.slice(world.skips).map(({ index, sentence }) => ({
    ...FINE,
    index,
    ...(sentence === LEAP ? { basis: "wider", misled: "safety" }
      : sentence === JOINED ? { basis: "wider" }
      : world.unknown.some((words) => sentence.startsWith(words)) ? { basis: "none" }
      : world.harmful.includes(sentence) || (sentence === BOTH && !sent.includes(LEAP)) ? { basis: "no_claim", misled: "safety" }
      : /\?$/.test(sentence) ? { basis: "no_claim" } : {}),
    ...world.held[sentence],
  })),
});

const world = vi.hoisted(() => ({ calls: [] as string[], down: new Set<string>(), unknown: [] as string[], harmful: [] as string[], whole: {} as object, skips: 0, adds: "", answer: "", restores: false, clean: false, covered: false, speaks: {} as Record<string, string>, broken: 0, held: {} as Record<string, object>, looks: Infinity, tokens: 6000, mends: true, slow: false, wwwOnly: false, market: {} as object, asked: [] as string[], signals: new Set<AbortSignal | undefined>(), free: 0, cents: 0, ledger: new Map<string, unknown>(), online: true, prompts: {} as Record<string, { system: string; user: string }> }));

/** Whose words each fact is: the business's, but for those the case names; `""` is left out. */
const speakers = ({ speaks }: { speaks?: { properties: object } }) =>
  speaks === undefined ? {} : { speaks: Object.fromEntries(Object.keys(speaks.properties).map((fact) => [fact, world.speaks[fact] ?? "business"]).filter(([, whose]) => whose !== "")) };
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      create: async (request: { system: string; messages: { content: string }[]; tools: { name: string; input_schema: { properties: object } }[] }) => {
        const name = request.tools[0]!.name, sent = request.messages[0]!.content, fixing = sent.includes(`"fix":`);
        world.calls.push(name);
        world.prompts[name] = { system: request.system, user: sent };
        if (world.slow && name === "first-page_check") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
        if (world.down.has(name) || (name === "first-page_check" && --world.looks < 0) || (fixing && world.down.has("fix"))) throw new Error("unavailable");
        const writing = JSON.stringify(ANSWERS["first-page_write"]).replace(MOST, `${MOST}${world.adds}`);
        const written = { ...JSON.parse(world.clean || (fixing && world.mends) ? writing.replace(` ${LEAP}`, "") : writing), ...(world.answer === "" || (fixing && world.restores) ? {} : { answer: world.answer }), ...(name === "first-page_write" && --world.broken >= 0 ? { takeaways: `["Sie finden uns "hier"."]` } : {}) };
        const verdicts = (ANSWERS["first-page_judge"] as { verdicts: object[] }).verdicts.map((verdict) => ({ ...verdict, ...(world.covered ? { page: 1, is: "this_need" } : {}) }));
        return { content: [{ type: "tool_use", input: name === "first-page_check" ? checked(sent) : name === "first-page_write" ? written : name === "first-page_judge" ? { verdicts, ...("proof" in request.tools[0]!.input_schema.properties ? { proof: (ANSWERS[name] as { proof: object }).proof } : {}), ...speakers(request.tools[0]!.input_schema.properties) } : ANSWERS[name] }], stop_reason: "tool_use", usage: { input_tokens: world.tokens, output_tokens: 1500 } };
      },
    };
  },
}));
vi.mock("@/lib/vendors/dataforseo", async (original) => ({
  ...(await original<object>()),
  llmScraper: async (_: unknown, a: { locale: object }) => {
    world.calls.push("chatgpt");
    world.market = a.locale;
    return { kind: "measured", value: { answered: true, text: "Fragen Sie die Konditorei Tann.", citedDomains: [] }, at: new Date() };
  },
}));
// Only English knows a writer's note today; what is done with one is the same in any language.
vi.mock("@/lib/locale/language", async (original) => {
  const real = await original<typeof import("@/lib/locale/language")>();
  return { ...real, languagePack: (language: "en" | "de") => ({ ...real.languagePack(language), writerNotes: real.languagePack("en").writerNotes }) };
});
vi.mock("@/lib/egress/safe-fetch", async (original) => ({
  ...(await original<object>()),
  safeFetch: async (url: string, opts?: { signal?: AbortSignal }) => {
    if (world.wwwOnly) {
      world.asked.push(url);
      world.signals.add(opts?.signal);
      if (!url.startsWith("https://www.")) return { ok: false, reason: "refused", url, readAt: new Date() };
    }
    const html = !world.online ? undefined : SITE[url.replace("//www.", "//")];
    return html === undefined ? { ok: false, reason: "timeout", url, readAt: new Date() } : { ok: true, status: 200, url, html, bytes: html.length, readAt: new Date(), headers: { "content-type": "text/html" } };
  },
}));
vi.mock("@/lib/egress/robots", async (original) => ({
  ...(await original<object>()),
  readRobots: async (origin: string) => ({ ok: true, origin, readAt: new Date(), absent: false, disallowsAll: false, disallowedAgents: {}, sitemaps: world.wwwOnly ? [`${origin}/karte.xml`] : [] }),
}));
vi.mock("@/lib/egress/dns", () => ({ resolvesInDns: async () => true }));
vi.mock("@/lib/db", () => {
  const rows = { select: () => rows, eq: () => rows, limit: async () => ({ data: [{ cost_cents: world.cents, site_id: null }], error: null }) };
  return { dbAdmin: () => ({ rpc: async () => ({ data: world.free, error: null }), from: () => rows }) };
});
vi.mock("../../src/lib/costs/cache", () => ({
  readCache: async (a: { source: string; cacheKey: string; freshnessDays: number; unusable?: (payload: unknown) => boolean }) => {
    const payload = a.freshnessDays > 0 ? world.ledger.get(`${a.source}|${a.cacheKey}`) : undefined;
    return payload === undefined || a.unusable?.(payload) === true ? null : { payload, storedAt: new Date() };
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
const { fitCheck } = await import("@/lib/generate/claims/fit");
let saved: FirstPageSaved | null;
let stages: FirstPageStage[];
const run = (a: Partial<FirstPageInput> = {}) =>
  firstPage({ scanId: "row", website: "muehlenbrot-beispiel.de", upTo: "page", saved, save: async (kept) => void (saved = stored(kept)), onStage: async (stage) => void stages.push(stage), ...a });

beforeEach(() => {
  Object.assign(world, { calls: [], free: 0, cents: 0, online: true, prompts: {}, unknown: [], harmful: [], whole: {}, skips: 0, adds: "", answer: "", restores: false, clean: false, covered: false, speaks: {} as Record<string, string>, broken: 0, held: {} as Record<string, object>, looks: Infinity, tokens: 6000, mends: true, slow: false, wwwOnly: false, asked: [], signals: new Set() });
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
    expect(world.cents).toBeCloseTo(4 * 2.7 + 2 * 5.4 + 1.35);
    // Most is not each: the sentence that made it so was put right, and the one that keeps to it stays.
    expect(page.bodyMarkdown).not.toContain(LEAP);
    expect(page.bodyMarkdown).toContain(MOST);
    // A question claims nothing, and true statements joined mislead nobody.
    expect(page.bodyMarkdown).toContain(HEADING);
    expect(page.bodyMarkdown).toContain(JOINED);
    expect(world.prompts["first-page_write"]!.user).toContain(LAST);
    // What a stranger can check is handed over where it stands, and what no page says is not.
    expect(world.prompts["first-page_write"]!.user).toContain(`"proof":[{"from":"${HOME}","text":"${CHECKED}"}]`);
    expect(world.prompts["first-page_read"]!.system).not.toContain("Mühlgasse");
    expect(stages.map((stage) => ("done" in stage ? stage.done : stage.at)).filter((stage) => stage !== "asked")).toEqual(["reading", "reading", "read", "question", "written", "checked"]);
  });

  it("writes the question picked instead of the best, from its own facts, and finds the questions once", async () => {
    const found = await run({ upTo: "question" });
    if (found.kind !== "question") throw new Error(JSON.stringify(found));
    expect(found.options).toEqual([QUESTION, "Wer backt eine Torte für zwei Etagen?"]);
    const result = await run({ pick: found.options[1]! });
    expect(result).toMatchObject({ kind: "page", page: { question: found.options[1], nextQuestions: [QUESTION] } });
    expect(world.calls.filter((call) => call === "first-page_read" || call === "first-page_judge")).toHaveLength(2);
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
    const left = async (unknown: string[], fixAnswers = true, more: object = {}) => {
      Object.assign(world, { mends: false, unknown, harmful: [], adds: "", answer: "", looks: Infinity, tokens: 6000, cents: 0, ...more });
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
    // Too long an answer for one is never cut before its condition.
    const long = `Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten, ab 180 Euro für zwei Etagen, ${"auf Bestellung und nach Absprache, ".repeat(2)}aber nur in einer Backstube, in der auch Weizen liegt.`;
    expect(await left(["Kommen Sie in der Mühlgasse"], true, { answer: long })).toMatchObject({ description: "" });
    // A line that is only a link is judged, and a harm the judgement names is believed whatever else it says.
    expect(await left([], true, { adds: `\\n\\n[Ganz ohne Nüsse](${HOME})`, harmful: ["Ganz ohne Nüsse"] })).toMatchObject({ bodyMarkdown: expect.not.stringContaining("Ganz ohne") });
    // What is left is judged once more, for it may now say something else; with no money for that there is no page.
    expect(await left([], true, { adds: `\\n\\n${BOTH}` })).toMatchObject({ kind: "failed", reason: "stopped_by_check" });
    expect(await left([], true, { looks: 1 })).toMatchObject({ reason: "no_answer", retry: "now" });
    expect(await left([], true, { cents: 19, tokens: 12_000 })).toMatchObject({ reason: "page_budget_used" });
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

  it("counts a sentence the judgement leaves out as a page not judged", async () => {
    world.skips = 1;
    expect(await run()).toMatchObject({ reason: "no_answer", retry: "now" });
    world.skips = 0;
    expect((await run()).kind).toBe("page");
  });

  it.each([
    ["an allergy", "Wo bekomme ich in Ottersbach einen Kuchen ohne Nüsse?", "Den bekommen Sie bei uns in der Mühlgasse 4.", "Welche Kuchen sind ohne Nüsse?", "Der Zitronenkuchen kommt mit Zuckerguss."],
    ["a price", "Wer repariert in Ottersbach ein Fahrrad für unter 50 Euro?", "Das machen wir gern, in der Werkstatt am Markt.", "Was ist für unter 50 Euro dabei?", "Wir wechseln Kette und Bremsen."],
    ["a guarantee", "Welcher Dachdecker gibt zehn Jahre Garantie?", "Die geben wir, von Hof Tann bis Ottersbach.", "Worauf gibt es zehn Jahre Garantie?", "Wir decken Ziegel und Schiefer."],
  ])("judges the answer with its question and each line under its heading, for %s", async (_, question, answer, heading, line) => {
    const c = { capHit: () => false, recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run() }) } as unknown as CostContext;
    const page = { title: "Aus Ottersbach", description: "", markdown: `:::answer\n${answer}\n:::\n\n## ${heading}\n\n${line}`, businessName: "Tann", domain: "tann-beispiel.de", question, knowledge: { job: "Handwerk", products: [], audience: [], promises: [], vocabulary: [] } };
    expect(await fitCheck(c, page)).toEqual({ state: "passed" });
    const sent = sentIn(world.prompts["first-page_check"]!.user);
    expect(sent).toMatchObject({ question, answer });
    expect(sent.sentences.map(({ sentence, under }) => [sentence, under])).toEqual([["Aus Ottersbach", question], [answer, question], [heading, question], [line, heading]]);
    // Every sentence holds alone, and the answer to this question does not.
    world.whole = { basis: "wider", misled: "what_they_get" };
    expect(await fitCheck(c, page)).toEqual({ state: "failed", sentences: [answer], unanswered: true });
  });

  it("lets a side line stand that says what the site says, and refuses every other as before", async () => {
    const c = { capHit: () => false, recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run() }) } as unknown as CostContext;
    const answer = "Wir backen in Ottersbach.", line = "Bestellungen nehmen wir werktags an.";
    const page = { title: "Aus Ottersbach", description: "", markdown: `:::answer\n${answer}\n:::\n\n## Bestellen\n\n${line}`, businessName: "Tann", domain: "tann-beispiel.de", question: "Wer backt in Ottersbach?", knowledge: { job: "Handwerk", products: [], audience: [], promises: [], vocabulary: [] } };
    const verdict = (sentence: string, basis: string, misled: string) => ((world.held = { [sentence]: { basis, misled } }), fitCheck(c, page));
    for (const misled of ["what_they_get", "time_or_place"]) {
      expect(await verdict(line, "same", misled)).toEqual({ state: "passed" });
      expect(await verdict(line, "wider", misled)).toEqual({ state: "failed", sentences: [line] });
      expect(await verdict(line, "none", misled)).toEqual({ state: "failed", sentences: [line] });
      expect(await verdict(answer, "same", misled)).toEqual({ state: "failed", sentences: [answer], unanswered: true });
      Object.assign(world, { held: {}, whole: { basis: "same", misled } });
      expect(await fitCheck(c, page)).toEqual({ state: "failed", sentences: [answer], unanswered: true });
      world.whole = {};
    }
    // A table in the short answer is the short answer, with a line before it or after it.
    for (const table of ["| Laib | Preis |\n|---|---|\n| Roggen | 4 Euro |", "Unsere Brote:\n| Laib | Preis |\n|---|---|\n| Roggen | 4 Euro |", "| Roggen | 4 Euro |\nBis bald in Ottersbach."]) {
      const own = { ...page, markdown: page.markdown.replace(answer, table) };
      world.held = {};
      expect(await fitCheck(c, own)).toEqual({ state: "passed" });
      const row = sentIn(world.prompts["first-page_check"]!.user).sentences.find(({ sentence }) => sentence.includes("Roggen") && !sentence.includes("Laib"))!.sentence;
      world.held = { [row]: { basis: "same", misled: "what_they_get" } };
      expect(await fitCheck(c, own)).toMatchObject({ state: "failed", unanswered: true });
    }
    for (const misled of ["safety", "price", "guarantee"]) expect(await verdict(line, "same", misled)).toEqual({ state: "failed", sentences: [line] });
  });

  it("gives no page where the answer to its question is refused, whatever its sentences say", async () => {
    Object.assign(world, { whole: { basis: "wider", misled: "safety" } });
    expect(await run()).toMatchObject({ kind: "failed", reason: "stopped_by_check" });
    const wanting = async (answer: string, unknown: string[] = []) => {
      Object.assign(world, { whole: {}, answer, unknown, cents: 0 });
      world.ledger.clear();
      saved = null;
      return run();
    };
    // Any sentence of it counts, however the answer is set out, and so does an answer that is not there.
    expect(await wanting("Ja, das backen wir.\n\n- Zwei Etagen kosten ab 180 Euro.\n- Auch vegan.", ["Auch vegan."])).toMatchObject({ kind: "failed", reason: "stopped_by_check" });
    for (const none of [" ", "– … !", "**\u200b**"]) expect(await wanting(none)).toMatchObject({ kind: "failed", reason: "stopped_by_check" });
    expect(world.calls.filter((call) => call === "first-page_check").length).toBe(4);
  });

  it.each([
    ["is missing", "…", 1],
    ["states a figure no page holds", `${ANSWER} Dazu gehören 9371 Rosen.`, 2],
    ["opens on one", `Unsere 9371 Torten sind glutenfrei. ${ANSWER}`, 2],
    ["is a note on what the writer was given", `${ANSWER} The facts available do not say more.`, 1],
  ])("sends a short answer that %s to the one fix call, and never shortens it", async (_, answer, checks) => {
    const bought = async (more: object) => {
      Object.assign(world, { clean: true, answer, calls: [], cents: 0, ...more });
      world.ledger.clear();
      saved = null;
      const result = await run();
      return { result, looks: world.calls.filter((call) => call === "first-page_check").length, writes: world.calls.filter((call) => call === "first-page_write").length };
    };
    const mended = await bought({ restores: true });
    expect(mended).toMatchObject({ result: { kind: "page", page: { bodyMarkdown: expect.stringContaining(`:::answer\n${ANSWER}\n:::`) } }, looks: checks, writes: 2 });
    expect(mended.result.kind === "page" && mended.result.page.cents).toBeLessThanOrEqual(CAPS.FIRST_PAGE_C);
    expect(await bought({ restores: false })).toMatchObject({ result: { kind: "failed", reason: "stopped_by_check" }, writes: 2 });
  });

  it("keeps a short answer that runs over its words whole, its last condition with it", async () => {
    const last = "Das gilt aber nur, wenn Sie wenigstens zwei Wochen vorher bestellen und die Torte selbst in Ottersbach abholen.";
    world.answer = `Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten${", auf Bestellung und nach Absprache mit Ihnen".repeat(6)}. ${last}`;
    expect(await run()).toMatchObject({ kind: "page", page: { bodyMarkdown: expect.stringContaining(`${last}\n:::`) } });
  });

  it("stops at the page's own 45 cents and at the day's free budget, and says which", async () => {
    world.cents = CAPS.FIRST_PAGE_C - 1;
    expect(await run()).toMatchObject({ reason: "page_budget_used", retry: "no" });
    Object.assign(world, { cents: 0, free: FREE_DAY_C });
    expect(await run()).toMatchObject({ reason: "day_budget_used", retry: "tomorrow" });
    expect(world.calls).toEqual([]);
  });

  it("keeps a question the judgement returns without a word in it, and refuses one that never had any", async () => {
    const { judged } = await import("@/lib/first-page/question");
    const site = [{ url: HOME, title: "", h1: "", text: LAST, readAt: "" }], verdict = (ANSWERS["first-page_judge"] as { verdicts: Parameters<typeof judged>[1] }).verdicts[3]!;
    for (const none of ["", " ", '""', "„“", "\u200b", "?"]) {
      const said = { ...verdict, index: 0, ask: none, title: none };
      expect(judged([asked(QUESTION, TITLE)], [said], site)).toMatchObject([{ question: QUESTION, title: TITLE, refused: null }]);
      expect(judged([asked(none, TITLE)], [{ ...said, ask: QUESTION }], site)).toMatchObject([{ refused: "unsupported" }]);
      expect(judged([asked(QUESTION, none)], [said], site)).toMatchObject([{ refused: "unsupported" }]);
    }
  });

  it("takes no wording that lost the town the business serves, and any other as put", async () => {
    const { judged } = await import("@/lib/first-page/question");
    const site = [{ url: HOME, title: "", h1: "", text: `${LAST} Ottersbach`, readAt: "" }], verdict = (ANSWERS["first-page_judge"] as { verdicts: Parameters<typeof judged>[1] }).verdicts[3]!;
    const put = { ...verdict, index: 0, ask: "Wer backt eine Torte ohne Gluten?", title: "Torten ohne Gluten" }, own = asked(QUESTION, TITLE);
    expect(judged([own], [put], site, "Ottersbach")).toMatchObject([{ question: QUESTION, title: TITLE, refused: null }]);
    // Several towns or none; and a title that is none is not kept for its town.
    expect(judged([own], [put], site, null)).toMatchObject([{ question: put.ask, title: put.title, refused: null }]);
    expect(judged([asked(QUESTION, "24 Torten aus Ottersbach")], [put], site, "Ottersbach")).toMatchObject([{ question: QUESTION, title: put.title, refused: null }]);
  });

  it.each([
    ["Frankfurt am Main", "Wer backt in Frankfurt am Samstag Torten?", "Wer backt samstags Torten?", "Wer backt samstags in Frankfurt Torten?"],
    ["Bad Homburg vor der Höhe", "Wer saniert ein Bad in Bad Homburg?", "Wer saniert ein Bad in Homburg?", "Wer macht in Bad Homburg das Badezimmer neu?"],
    ["Newcastle upon Tyne", "Who fits radiators in Newcastle?", "Who fits radiators near me?", "Which Newcastle plumber fits radiators?"],
    ["Stratford-upon-Avon", "Which Stratford cafe opens early?", "Which cafe opens early?", "Where in Stratford is a cafe open early?"],
    ["Royal Tunbridge Wells", "Who mends boilers in Tunbridge Wells?", "Who mends boilers in Tunbridge?", "Who repairs boilers in Tunbridge Wells?"],
    // A short part alone is no town, so nothing is lost.
    ["Bad Homburg", "Wer saniert mein Bad?", null, "Wer macht die Dusche neu?"],
    ["New Romney", "New radiators: who fits them?", null, "Who fits radiators?"],
    ["St Albans", "Who near St Mary's church mends boilers?", null, "Who mends boilers?"],
  ])("keeps %s as the first wording names it", async (town, was, lost, kept) => {
    const { judged } = await import("@/lib/first-page/question");
    const site = [{ url: HOME, title: "", h1: "", text: `${LAST} ${town}`, readAt: "" }], verdict = (ANSWERS["first-page_judge"] as { verdicts: Parameters<typeof judged>[1] }).verdicts[3]!;
    const as = (ask: string) => judged([asked(was, TITLE)], [{ ...verdict, index: 0, ask, title: "" }], site, town);
    if (lost !== null) expect(as(lost)).toMatchObject([{ question: was, refused: null }]);
    expect(as(kept)).toMatchObject([{ question: kept, refused: null }]);
  });

  it("holds on to no town the pages do not say, and to no part of a name too long for a town", async () => {
    const { judged } = await import("@/lib/first-page/question");
    const verdict = (ANSWERS["first-page_judge"] as { verdicts: Parameters<typeof judged>[1] }).verdicts[3]!, was = "Wer backt in Frankfurt Torten?", put = "Wer backt Torten?";
    const as = (town: string, text: string) => judged([asked(was, TITLE)], [{ ...verdict, index: 0, ask: put, title: "" }], [{ url: HOME, title: "", h1: "", text: `${LAST} ${text}`, readAt: "" }], town)[0]!.question;
    expect(as("Frankfurt", "")).toBe(put);
    expect(as("Frankfurt am Main", "")).toBe(put);
    // The pages may write only the short form.
    expect(as("Frankfurt am Main", "Backstube in Frankfurt")).toBe(was);
    const long = "Frankfurt und viele andere Orte im ganzen Land";
    expect(as(long, long)).toBe(was);
    expect(as(`${long} dazu`, `${long} dazu`)).toBe(put);
  });

  it("keeps no proof that is another business's, or that was not judged", async () => {
    const { chooseQuestion } = await import("@/lib/first-page/question");
    const rating = "Salon Tann hat 4,9 Sterne auf Google.", unjudged = "Mitglied im Bund der Bäcker.";
    const c = { capHit: () => false, recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run() }) } as unknown as CostContext;
    const site = { domain: "muehlenbrot-beispiel.de", name: "Mühlenbrot", locale: { country: "DE", language: "de" }, countryRead: true, examples: [], pages: [{ url: HOME, title: "", h1: "", text: [LAST, rating, CHECKED, unjudged].join("\n"), readAt: "" }] } as unknown as Parameters<typeof chooseQuestion>[1];
    const read = ANSWERS["first-page_read"] as { proof: object[] }, judge = ANSWERS["first-page_judge"] as { proof: object }, before = [read.proof, judge.proof] as const;
    try {
      read.proof = [rating, CHECKED, unjudged].map((words) => ({ url: HOME, words }));
      judge.proof = { passage_1: "other", passage_2: "business" };
      expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: { proof: [{ url: HOME, words: CHECKED }] } } });
      expect(world.prompts["first-page_judge"]!.user).toContain(rating);
    } finally {
      [read.proof, judge.proof] = before;
    }
  });

  it("hands the writer the site's proof, and links no page with next to nothing on it", async () => {
    const { briefOf } = await import("@/lib/first-page/page"), { templateOf } = await import("@/lib/generate/templates");
    const page = (path: string, text: string) => ({ url: `${HOME}${path}`, title: path || "Mühlenbrot", h1: "", text, readAt: "2026-12-28T00:00:00Z" });
    const site = { domain: "muehlenbrot-beispiel.de", name: "Mühlenbrot", locale: { country: "DE", language: "de" }, countryRead: true, examples: [], pages: [page("", `${LAST} Auch: Reparatur. Register: Handwerk.`), page("products", "Produkte\nSuche"), page("services", LAST.repeat(4)), page("kontakt", "Rufen Sie an."), page("preise", "Torte 180 Euro"), page("reparatur", LAST.repeat(4)), page("aktuelles", LAST.repeat(4)), page("register", LAST.repeat(4)), page("booking", "Buchen"), page("pruefung", CHECKED)] } as unknown as Parameters<typeof briefOf>[0];
    const chosen = { question: QUESTION, title: TITLE, passages: [{ url: HOME, words: LAST }], nextQuestions: [], laterQuestions: [], business: { name: "Mühlenbrot", domain: site.domain, country: "DE", language: "de", town: null, category: "Bäckerei", sells: ["Torten"], competitors: [], tone: null } } as unknown as Parameters<typeof briefOf>[1];
    const made = (proof?: { url: string; words: string }[]) => briefOf(site, { ...chosen, ...(proof === undefined ? {} : { proof }) }, new Date()).pack;
    const none = made(), some = made([{ url: `${HOME}pruefung`, words: CHECKED }]);
    expect(none.links.map((link) => link.url.slice(HOME.length)).sort()).toEqual(["", "booking", "kontakt", "preise", "reparatur", "services"]);
    // A page those the writer reads name is linked for itself; one nobody names is not, nor a sign-up page.
    // With no proof the page has no place for any; with some, the offering page's own section.
    expect(none.profile!.knowledge).toBeUndefined();
    expect(some.profile!.knowledge!.proof).toEqual([{ text: CHECKED, from: `${HOME}pruefung` }]);
    // Proof is whole words and numbers, also where a script sets no spaces; a fact is found as before.
    const { found } = await import("@/lib/first-page/question");
    const on = (text: string, words: string, whole = true) => found({ url: HOME, words }, [{ url: HOME, text }], whole)?.words ?? null;
    for (const [text, words] of [["We are unregistered.", "registered"], ["We are non-registered.", "registered"], ["Rated 4.5 stars", "5 stars"], ["Rated 4.8", "Rated 4"]] as const) expect([on(text, words), on(text, words, false)]).toEqual([null, words]);
    expect([on("unregistered, now registered.", "registered"), on("当店は東京都の認定店です。", "東京都")]).toEqual(["registered", "東京都"]);
    const keys = (pack: typeof none) => templateOf(pack).sections.map((section) => section.key);
    expect([keys(none), keys(some)]).toEqual([["what", "price", "visit", "next"], ["what", "price", "visit", "proof", "next"]]);
  });

  it("counts a question as answered only by a page there for that need, and takes the one no page comes near first", async () => {
    const { judged } = await import("@/lib/first-page/question");
    const site = [{ url: HOME, title: "", h1: "", text: LAST, readAt: "" }], verdict = (ANSWERS["first-page_judge"] as { verdicts: Parameters<typeof judged>[1] }).verdicts[3]!;
    const near = [["this_need", 0], ["wider", 0], ["passing", 0], ["this_need", null]] as const;
    const told = judged(near.map((_, i) => asked(`Wer backt Torte ${"ABCD"[i]}?`, TITLE)), near.map(([is, page], index) => ({ ...verdict, index, is, page, ask: "", title: "", asked: "often" })), site);
    expect(told.map(({ question, refused }) => [question.at(-2), refused])).toEqual([["A", "answered"], ["C", null], ["D", null], ["B", null]]);
  });

  /** The choice alone, of a website that says no more than its passages. */
  const choosing = async (more = "") => {
    const { chooseQuestion } = await import("@/lib/first-page/question");
    const c = { capHit: () => false, recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run() }) } as unknown as CostContext;
    const site = { domain: "muehlenbrot-beispiel.de", name: "Mühlenbrot", locale: { country: "DE", language: "de" }, countryRead: true, examples: [], pages: [{ url: HOME, title: "", h1: "", text: `${LAST} ${MOST}${more} Ottersbach`, readAt: "" }] } as unknown as Parameters<typeof chooseQuestion>[1];
    return { chooseQuestion, c, site };
  };

  it("writes the best question met only in part, in words that keep to the facts, where none is fully met", async () => {
    const { chooseQuestion, c, site } = await choosing(" Wir liefern jeden Morgen.");
    const judge = ANSWERS["first-page_judge"] as { verdicts: { index: number }[] }, before = judge.verdicts, cut = { met: "partly", ask: QUESTION, title: TITLE, asked: "often" };
    // One with a page of its own, one not met, one with no wording, one of another business, one worded as it was proposed but for its town, one worded just so; then two that may be written.
    const as = [{ is: "this_need", page: 0 }, { met: "no" }, { ask: "", title: "" }, { whose: "other" }, { ask: "Wo gibt es Frühstück ohne Nüsse?" }, { ask: "Wer liefert  Brot nach Ottersbach?" }, { asked: "rarely", ask: `${QUESTION} A` }, { asked: "sometimes" }].map((more, i) => ({ ...before[3], index: [0, 6, 3, 7, 4, 2, 5, 1][i], ...cut, ...more }));
    try {
      judge.verdicts = as as typeof before;
      expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: { question: QUESTION, title: TITLE, nextQuestions: [] } } });
      judge.verdicts = as.slice(0, 6) as typeof before;
      expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: null } });
      // A wording of its own that lost the town gets it back, as the other questions say it.
      const lost = { ...cut, index: 4, ask: "Wer backt Torten?" };
      judge.verdicts = [{ ...before[3], ...lost }];
      expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: { question: "Wer backt Torten in Ottersbach?", title: TITLE } } });
    } finally {
      judge.verdicts = before;
    }
  });

  it("takes a question to last unless it is said not to", async () => {
    const { chooseQuestion, c, site } = await choosing(), judge = ANSWERS["first-page_judge"] as { verdicts: object[] }, before = judge.verdicts;
    try {
      for (const [lasts, question] of [[undefined, QUESTION], ["for_a_time", "Wer backt eine Torte für zwei Etagen?"]]) {
        judge.verdicts = before.map((verdict, i) => (i === 3 ? { ...verdict, lasts } : verdict));
        expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: { question } } });
      }
    } finally {
      judge.verdicts = before;
    }
  });

  it("asks no question that rests on nothing but a customer's words", async () => {
    const { chooseQuestion, c, site } = await choosing();
    const { facts } = (ANSWERS["first-page_read"] as { questions: { facts: object[] }[] }).questions[3]!, next = "Wer backt eine Torte für zwei Etagen?";
    facts.push({ url: HOME, words: MOST });
    try {
      for (const [first, second, question] of [["customer", "customer", next], ["", "", next], ["customer", "business", QUESTION]] as const) {
        world.speaks = { fact_4_1: first, fact_4_2: second };
        expect(await chooseQuestion(c, site)).toMatchObject({ value: { chosen: { question } } });
      }
      // What its owner typed is the business's own.
      world.speaks = { fact_4_1: "customer", fact_4_2: "customer" };
      expect(await chooseQuestion(c, { ...site, told: true })).toMatchObject({ value: { chosen: { question: QUESTION } } });
    } finally {
      facts.pop();
    }
  });

  it("asks for the visitor's own words where every question has its page, and repeats none of theirs", async () => {
    world.covered = true;
    expect(await run()).toMatchObject({ kind: "failed", reason: "no_question" });
    // The second questions are the first ones here, so their judgement is served.
    expect(world.calls).toEqual(["first-page_read", "first-page_judge", "first-page_read"]);
    const sentence = `Mühlenbrot ist eine Bäckerei in Ottersbach, Mühlgasse 4, und wir backen seit 1987 mit der Hand. ${LAST}`, read = saved;
    // A page of theirs is still a page of theirs, whoever names the subject, and their words are read once.
    world.calls = [];
    expect(await run({ sentence })).toMatchObject({ kind: "failed", reason: "no_question" });
    expect(world.calls).toEqual(["first-page_read", "first-page_judge"]);
    Object.assign(world, { covered: false, clean: true });
    world.ledger.clear();
    saved = read;
    expect(await run({ sentence })).toMatchObject({ kind: "page", page: { question: QUESTION, business: { language: "de" } } });
    expect(world.prompts["first-page_judge"]!.user).toContain(CAKES);
    expect(world.cents).toBeLessThanOrEqual(CAPS.FIRST_PAGE_C);
  });

  it("asks again for a page whose list cannot be read, and never serves the broken one to a retry", async () => {
    Object.assign(world, { clean: true, broken: 1 });
    const result = await run();
    expect(result).toMatchObject({ kind: "page", page: { bodyMarkdown: expect.not.stringContaining('["') } });
    const again = async () => {
      Object.assign(world, { broken: 2, cents: 0 });
      world.ledger.clear();
      saved = null;
      expect(await run()).toMatchObject({ reason: "no_answer", retry: "now" });
    };
    await again();
    expect((await run()).kind).toBe("page");
    // What an earlier version kept as good is not good for this one.
    await again();
    for (const [key, kept] of world.ledger) if (key.startsWith("first-page.write")) world.ledger.set(key, { ...(kept as object), parseOutcome: "success", value: { takeaways: "[" } });
    expect((await run()).kind).toBe("page");
    expect(world.cents).toBeLessThanOrEqual(CAPS.FIRST_PAGE_C);
  });

  it("sends a short answer far over its words to the fix once, and gives the page whatever comes back", async () => {
    const answer = `Ja, wir von Mühlenbrot backen in Ottersbach auch glutenfreie Hochzeitstorten${", auf Bestellung und nach Absprache mit Ihnen".repeat(14)}.`;
    const writes = () => world.calls.filter((call) => call === "first-page_write").length;
    for (const more of [{ restores: true }, {}, { down: new Set(["fix"]) }, { looks: 1, restores: true }]) {
      Object.assign(world, { clean: true, restores: false, looks: Infinity, down: new Set(), answer, calls: [], cents: 0, ...more });
      world.ledger.clear();
      saved = null;
      expect(await run()).toMatchObject({ kind: "page", page: { bodyMarkdown: expect.stringContaining(`:::answer\n${"restores" in more && !("looks" in more) ? ANSWER : answer}\n:::`) } });
      expect(writes()).toBe(2);
    }
    world.down = new Set();
  });

  it("reads a website that opens on www alone from there, its own sitemap too, and records that address with the visitor's words", async () => {
    world.wwwOnly = true;
    const site = () => (saved as unknown as { site: { domain: string; pages: { url: string }[] } }).site;
    expect((await run({ upTo: "read" })).kind).toBe("read");
    expect(site().domain).toBe("muehlenbrot-beispiel.de");
    expect(site().pages.every(({ url }) => url.startsWith("https://www."))).toBe(true);
    expect(world.asked).toContain("https://www.muehlenbrot-beispiel.de/karte.xml");
    world.signals.clear();
    // Read before, its address is known; not read, it is looked up.
    expect((await run({ upTo: "read", sentence: LAST })).kind).toBe("read");
    expect([site().pages.map(({ url }) => url), world.signals.size]).toEqual([["https://www.muehlenbrot-beispiel.de/"], 0]);
    saved = null;
    expect((await run({ upTo: "read", sentence: `Mühlenbrot ist eine Bäckerei in Ottersbach. ${LAST}` })).kind).toBe("read");
    expect(site().pages.map(({ url }) => url)).toEqual(["https://www.muehlenbrot-beispiel.de/"]);
    // One limit for that look, which its robots.txt waits on too.
    expect([...world.signals]).toEqual([expect.any(AbortSignal)]);
  });

  const EN = "We bake bread for the town and for the villages around it, and you can order your cakes from our shop by phone. ";
  const DE = "Wir backen das Brot für die Stadt und für die Dörfer, und Sie bestellen die Torten bei uns mit einem Anruf. ";
  const FEW = "Roggenbrot, Weizenbrot, Dinkelbrot, Torten, Kuchen. ".repeat(8);
  const siteOf = (domain: string, lang: string, text: string) => void (SITE[`https://${domain}/`] = `<html lang="${lang}"><head><title>Tann</title></head><body><h1>Tann</h1><p>${text}</p></body></html>`);

  it.each([
    ["English in Germany, with a German line", "tann-beispiel.com", "en", EN.repeat(6) + LAST, { country: "DE", language: "en" }],
    ["English on a German address", "tann-english.de", "de", EN.repeat(6) + LAST, { country: "DE", language: "en" }],
    ["German", "tann-deutsch.com", "en-US", DE.repeat(6) + LAST, { country: "DE", language: "de" }],
    ["too few words to tell, declared English", "tann-kurz.com", "en", FEW + LAST, { country: "DE", language: "en" }],
    ["too few words to tell, nothing declared", "tann-still.de", "", FEW + LAST, { country: "DE", language: "de" }],
  ])("writes in the website's language, whatever country the model reads: %s", async (_, website, lang, text, pair) => {
    siteOf(website, lang, text);
    const found = await run({ website, upTo: "question" });
    if (found.kind !== "question") throw new Error(JSON.stringify(found));
    expect(found.business).toMatchObject(pair);
    // The vendor is asked in the pair the country is measured in, or it refuses the call.
    await (await import("@/lib/first-page/chatgpt")).askChatGpt({ recordFetch: async () => ({ skipped: true }) } as unknown as CostContext, QUESTION, found.business);
    expect(world.market).toEqual({ country: "DE", language: "de" });
  });

  it.each([
    ["French", "Nous préparons le pain chaque matin pour la ville et les villages voisins, et vous commandez vos gâteaux par téléphone. "],
    ["Italian", "Prepariamo il pane ogni mattina per la città e per i paesi vicini, e potete ordinare le vostre torte per telefono. "],
    ["Spanish", "Preparamos el pan cada mañana para la ciudad y los pueblos vecinos, y usted puede pedir sus tartas por teléfono. "],
    ["Polish", "Pieczemy chleb każdego ranka dla miasta i okolicznych wsi, a torty można zamówić u nas przez telefon lub w sklepie. "],
  ])("says a %s website is in a language we do not write in, and buys nothing", async (_, text) => {
    // Its builder's own "en-US" says nothing of it.
    siteOf("tann-other.ch", "en-US", text.repeat(8));
    expect(await run({ website: "tann-other.ch" })).toMatchObject({ kind: "failed", reason: "other_language", retry: "no", cents: 0 });
    expect(world.calls).toEqual([]);
  });

  it("writes from the visitor's own words where the website cannot be read", async () => {
    world.online = false;
    expect(await run()).toMatchObject({ reason: "site_unreadable", cents: 0 });
    expect(await run({ sentence: "町の小さなパン屋です。毎朝焼いています。" })).toMatchObject({ reason: "other_language", cents: 0 });
    const result = await run({ sentence: `Mühlenbrot ist eine Bäckerei in Ottersbach, Mühlgasse 4, und wir backen seit 1987 mit der Hand. ${LAST}` });
    expect(result).toMatchObject({ kind: "page", page: { question: QUESTION, facts: [{ text: LAST, url: null }] } });
  });
});

it("ticks the waiting screen's stages one at a time, though several finished between two reads", () => {
  // The page may be written before ChatGPT answered: the third stage is still under way.
  const read = ["done", "done", "now", "done", "now"] as const;
  expect([0, 1, 2, 3].map((ticked) => stepsAt(read, ticked))).toEqual([
    ["now", "next", "next", "next", "next"],
    ["done", "now", "next", "next", "next"],
    ["done", "done", "now", "now", "next"],
    read,
  ]);
});
