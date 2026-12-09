// The review's client form gets its sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";

export const markWords = () => wordsOf(["review.note", "review.mark.group", "review.mark.ok", "review.note.save", "review.mark.flag", "review.mark.failed"]);
export type MarkWords = ReturnType<typeof markWords>;
