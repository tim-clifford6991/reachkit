// The stale-facts step on ReachKit's own site at 0¢: the 30 Nov and 5 Dec reads of /pricing give the week's sets, and
// each hosted article stating an old figure is corrected with no rewrite returned, as an unmeasured call leaves it.
// The €49 set main raised on the same reads (`set-eur-49-main.json`) shows what a sentence sent to the model becomes.
import "../../generate/env";
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { corrected } from "@/lib/fact-changes/correct";
import { factChanges, lastTwoReads } from "@/lib/fact-changes/detect";
import type { FactChange } from "@/lib/fact-changes/detect";
import { mentionsOn } from "@/lib/fact-changes/match";
import eur49 from "./set-eur-49-main.json";

const here = (file: string) => new URL(file, import.meta.url).pathname;
const url = "https://reachkit.app/pricing", old = readFileSync(here("pricing-2026-11-30.txt"), "utf8");
const reads = [{ url, text: old, at: new Date("2026-11-23") }, { url, text: old, at: new Date("2026-11-30") }, { url, text: readFileSync(here("pricing-2026-12-05.txt"), "utf8"), at: new Date("2026-12-05") }];
const whose = { name: "ReachKit", domain: "reachkit.app", rivals: ["Analyze AI", "Peec AI", "Otterly", "Profound", "AEO Engine"] };

it("raises only the figure /pricing no longer states and drops no sentence it could not rewrite", async () => {
  const sets = factChanges("reachkit", lastTwoReads(reads), "en");
  const out = ["# Stale facts on reachkit.app", "", ...sets.map((set) => `- Set: ${set.kind} / ${set.unit} / old ${JSON.stringify(set.old)}`)];
  for (const file of readdirSync(here("pages")).sort()) {
    const body = readFileSync(here(`pages/${file}`), "utf8");
    out.push("", `## ${file.replace(/\.txt$/, "")}`, "");
    for (const [name, of] of [["Sets", sets], ["Main's €49 set", [eur49 as FactChange]]] as const) {
      const words = { title: "", heading: null, description: null, faq: [], body }, mentions = mentionsOn(words, of, whose, "en");
      const done = corrected(words, mentions, new Map(), "en"), now = done.words.body.split("\n"), lines = body.split("\n");
      const kept = mentions.filter((m) => m.fix === "call").filter((m) => done.words.body.includes(m.text)).length;
      out.push(`${name}:`, ...mentions.map((m) => `- ${m.place} ${typeof m.fix === "object" ? "swap" : m.fix}: ${m.text.trim()}`));
      out.push(`- Lines changed: ${lines.filter((line) => !now.includes(line)).length} of ${lines.length}; call sentences kept: ${kept}; left: ${[...new Set(done.left.map((m) => m.place))].join(",") || "none"}`);
    }
  }
  await expect(out.join("\n") + "\n").toMatchFileSnapshot("facts.md");
});
