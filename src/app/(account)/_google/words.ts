// The Google connection's sentences, read on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { DIALOG } from "../app/settings/words";

export const googleWords = () =>
  wordsOf([
    ...DIALOG, "settings.google.label", "settings.google.lead", "settings.google.access", "settings.google.open", "settings.google.connect", "settings.google.another",
    "settings.google.again", "settings.google.state.none", "settings.google.state.connected", "settings.google.state.ended", "settings.google.empty", "settings.google.declined",
    "settings.google.failed", "settings.google.disconnect.line", "settings.google.disconnect", "settings.google.disconnected", "settings.google.disconnect.refused",
    "setup.google.title", "setup.google.optional",
  ]);
export type GoogleWords = ReturnType<typeof googleWords>;
