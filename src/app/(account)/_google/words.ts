// The sentences both Google connections share, read on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { DIALOG } from "../app/settings/words";

export const googleWords = () =>
  wordsOf([
    ...DIALOG, "settings.google.open", "settings.google.connect", "settings.google.another", "settings.google.again", "settings.google.state.none",
    "settings.google.state.connected", "settings.google.state.ended", "settings.google.declined", "settings.google.failed", "settings.google.disconnect",
    "settings.google.disconnected", "settings.google.disconnect.refused", "settings.profile.state.choose", "settings.profile.choose.open",
    "settings.profile.choose.label", "settings.profile.choose.save", "business.profile.unread", "setup.google.title", "setup.google.optional",
  ]);
export type GoogleWords = ReturnType<typeof googleWords>;
