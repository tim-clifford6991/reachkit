// SPEC §7 (R9) — the sentences `TakeDown.tsx` says, by registry key: the screen's server parent reads them, so the
// client control carries strings and not the registry.
import type { Words } from "@/lib/presentation/copy/fill";
import type { ControlWords } from "./TakeDown";

const STOP = { action: "publish.veto.ask.action", done: "draft.stop.done", refused: "draft.stop.refused" } as const;
const PUT_BACK = { action: "draft.action.put-back", done: "draft.put-back.done", refused: "draft.put-back.refused", claimed: "draft.put-back.claimed" } as const;
export const STOP_KEYS = Object.values(STOP);
export const PUT_BACK_KEYS = Object.values(PUT_BACK);

export function stopWords(words: Words<(typeof STOP_KEYS)[number]>): ControlWords {
  return { action: words[STOP.action], done: words[STOP.done], refused: words[STOP.refused] };
}

export function putBackWords(words: Words<(typeof PUT_BACK_KEYS)[number]>): ControlWords {
  return { action: words[PUT_BACK.action], done: words[PUT_BACK.done], refused: words[PUT_BACK.refused], claimed: words[PUT_BACK.claimed] };
}
