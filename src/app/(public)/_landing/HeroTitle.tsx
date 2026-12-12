"use client";
// The hero's H1 and its row of engine marks (DESIGN *The hero*): the static HTML holds ChatGPT alone, the name then steps
// through the six until a mark is chosen, and never moves under reduced motion.
/* eslint-disable @next/next/no-img-element -- small static SVGs from `public/engines/`, drawn as they are */
import type React from "react";
import { useEffect, useState } from "react";

// Marks and wordmarks from the open-source lobe-icons set; each stays its owner's trademark, used only to name the engine.
// `wide` is the wordmark's viewBox width at a height of 24, so the image reserves its box before it decodes.
const ENGINES: readonly { name: string; mark: string; word?: string; wide?: number; wordOnly?: true }[] = [
  { name: "ChatGPT", mark: "openai.svg" },
  { name: "Claude", mark: "claude-color.svg", word: "claude-text.svg", wide: 97 },
  { name: "Grok", mark: "grok.svg", word: "grok-text.svg", wide: 63 },
  { name: "Perplexity", mark: "perplexity-color.svg", word: "perplexity-text.svg", wide: 117 },
  { name: "Gemini", mark: "gemini-color.svg", word: "gemini-text.svg", wide: 98 },
  { name: "Google", mark: "google-color.svg", word: "google-word.svg", wide: 77, wordOnly: true },
];
const STEP_MS = 2200;
const DECORATIVE = "";
// The engine's line is a block, so without a space the static text would read "byChatGPT".
const SPACE = " ";

// The ink-coloured files are drawn in the light theme's ink, so the dark theme turns them light.
const art = (file: string): { src: string; ink: string } => ({
  src: `/engines/${file}`,
  ink: file === "openai.svg" || file === "grok.svg" || file.endsWith("-text.svg") ? "dark:[filter:invert(1)]" : "",
});

function Name(p: { engine: (typeof ENGINES)[number] }): React.JSX.Element {
  const mark = art(p.engine.mark);
  const word = p.engine.word === undefined ? undefined : art(p.engine.word);
  return (
    <>
      {p.engine.wordOnly ? null : <img src={mark.src} alt={DECORATIVE} width={24} height={24} className={`h-[0.9em] w-auto ${mark.ink}`} />}
      {/* No ChatGPT wordmark file exists, so its name is set in the page's own face. */}
      {word === undefined ? (
        <span className="font-semibold">{p.engine.name}</span>
      ) : (
        <img src={word.src} alt={p.engine.name} width={p.engine.wide} height={24} className={`h-[0.9em] w-auto ${word.ink}`} />
      )}
    </>
  );
}

export function HeroTitle(p: { title: React.ReactNode }): React.JSX.Element {
  // `left` is the name sliding out; null until the first change, so the first paint never animates.
  const [shown, setShown] = useState<{ at: number; left: number | null }>({ at: 0, left: null });
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    if (chosen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setShown((s) => ({ at: (s.at + 1) % ENGINES.length, left: s.at })), STEP_MS);
    return () => clearInterval(timer);
  }, [chosen]);

  const choose = (k: number): void => {
    setChosen(true);
    setShown((s) => (s.at === k ? s : { at: k, left: s.at }));
  };

  return (
    <>
      {/* The mark's inline box is taller than t-hero's line, so the padding holds it inside the title. */}
      <h1 className="t-hero w-full py-1.5">
        {p.title}
        {SPACE}
        {/* One fixed height that fits the widest wordmark, so nothing under the title moves. */}
        <span className="relative block h-[1.42em] overflow-hidden">
          {ENGINES.map((engine, k) =>
            k === shown.at || k === shown.left ? (
              <span
                key={engine.name}
                aria-hidden={k === shown.at ? undefined : true}
                // Reduced motion turns every transition off (`tailwind.css`), so the name is then drawn at once.
                className={`absolute inset-0 flex items-center justify-center gap-2 whitespace-nowrap transition duration-450 ${
                  k === shown.at ? (shown.left === null ? "" : "starting:[translate:0_70%] starting:opacity-0") : "[translate:0_-70%] opacity-0"
                }`}
              >
                <Name engine={engine} />
              </span>
            ) : null,
          )}
        </span>
      </h1>
      <div className="flex flex-wrap justify-center gap-2.5">
        {ENGINES.map((engine, k) => {
          const mark = art(engine.mark);
          return (
            <button
              key={engine.name}
              type="button"
              aria-label={engine.name}
              aria-pressed={k === shown.at}
              onClick={() => choose(k)}
              className={`btn btn-square btn-lg bg-base-100 ${k === shown.at ? "border-primary border-2" : ""}`}
            >
              <img src={mark.src} alt={DECORATIVE} width={24} height={24} className={`size-6 ${mark.ink}`} />
            </button>
          );
        })}
      </div>
    </>
  );
}
