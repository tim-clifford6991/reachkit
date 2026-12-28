// Overview's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { DESTINATION_KEYS } from "../../_destination/words";

export const checkWords = () =>
  wordsOf([...DESTINATION_KEYS, "overview.connect.unchecked", "overview.connect.checked", "overview.connect.check"]);
export type CheckWords = ReturnType<typeof checkWords>;
export const stopWords = () => wordsOf(["overview.waiting.stop", "overview.waiting.stopped", "overview.waiting.stop-refused"]);
export type StopWords = ReturnType<typeof stopWords>;
export const confirmWords = () => wordsOf(["overview.business.confirm", "overview.business.confirmed", "settings.answer.could-not-ask"]);
export type ConfirmWords = ReturnType<typeof confirmWords>;
