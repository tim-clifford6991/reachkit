// Overview's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";

export const checkWords = () =>
  wordsOf([
    "settings.destination.check.dns.points-elsewhere", "settings.destination.check.not-configured.unconfirmed", "settings.destination.check.could-not-ask",
    "settings.destination.check.too-soon", "settings.destination.check.live", "overview.connect.unchecked", "overview.connect.checked",
    "overview.connect.check", "overview.connect.guide", "overview.connect.hourly",
  ]);
export type CheckWords = ReturnType<typeof checkWords>;
export const stopWords = () => wordsOf(["overview.waiting.stop", "overview.waiting.stopped", "overview.waiting.stop-refused"]);
export type StopWords = ReturnType<typeof stopWords>;
