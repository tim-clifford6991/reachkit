// The app error card's sentences, read by the app layout: the boundary takes no props, and offline no chunk could bring them.
"use client";

import type React from "react";
import { createContext, use } from "react";
import type { ErrorWords } from "./words";

const Words = createContext<ErrorWords | null>(null);

export function ErrorWordsProvider(p: { words: ErrorWords; children: React.ReactNode }): React.JSX.Element {
  return <Words value={p.words}>{p.children}</Words>;
}

export function useErrorWords(): ErrorWords {
  const words = use(Words);
  if (words === null) throw new Error("useErrorWords(): the app layout's ErrorWordsProvider is missing.");
  return words;
}
