// The words of a page as a text reader meets them: one line per block, in page order, with nothing a person cannot see.
import { HTMLElement, TextNode } from "node-html-parser";

const UNSEEN = new Set(["script", "style", "template", "noscript", "svg", "select", "textarea", "iframe", "head"]);
const INLINE = new Set([
  "a", "abbr", "b", "bdi", "bdo", "button", "cite", "code", "data", "del", "em", "font", "i", "ins", "label", "mark", "q", "s", "small", "span",
  "strong", "sub", "sup", "time", "u", "var", "wbr",
]);

/** The visible lines under `root`, each with its spaces collapsed. */
export function linesOf(root: HTMLElement): string[] {
  let out = "";
  const walk = (element: HTMLElement): void => {
    let afterElement = false;
    for (const child of element.childNodes) {
      if (child instanceof TextNode) {
        out += child.text.replace(/\s+/g, " ");
        afterElement = false;
      } else if (child instanceof HTMLElement) {
        const tag = child.rawTagName?.toLowerCase() ?? "";
        // A struck-out price is one nobody pays.
        if (UNSEEN.has(tag) || tag === "s" || tag === "del" || child.hasAttribute("hidden") || child.getAttribute("aria-hidden") === "true") continue;
        const inline = INLINE.has(tag);
        if (!inline) out += "\n";
        else if (afterElement) out += " ";
        walk(child);
        if (!inline) out += "\n";
        afterElement = true;
      }
    }
  };
  walk(root.querySelector("body") ?? root);
  return out.split("\n").map((line) => line.replace(/[\u200b-\u200d\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim()).filter((line) => line !== "");
}

/** How many words a text holds, in any script: Japanese and Thai write none apart. */
export function wordsIn(text: string): number {
  let count = 0;
  for (const part of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) if (part.isWordLike === true) count++;
  return count;
}

/** Fewer words than this on a home page say too little of a business to be read or listed for anything. */
const FEW_WORDS = 50;
export const tooFewWords = (text: string): boolean => wordsIn(text) < FEW_WORDS;
