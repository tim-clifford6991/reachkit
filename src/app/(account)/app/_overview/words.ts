// Overview's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { DESTINATION_KEYS } from "../../_destination/words";

export const checkWords = () =>
  wordsOf([...DESTINATION_KEYS, "overview.connect.unchecked", "overview.connect.checked"]);
export type CheckWords = ReturnType<typeof checkWords>;
export const stopWords = () => wordsOf(["publish.veto.ask.action", "overview.waiting.stopped", "draft.answer.veto.update", "overview.waiting.stop-refused"]);
export type StopWords = ReturnType<typeof stopWords>;
export const confirmWords = () => wordsOf(["overview.business.confirm", "overview.business.confirmed", "settings.answer.could-not-ask"]);
export type ConfirmWords = ReturnType<typeof confirmWords>;
