// The shell's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { ROW_COPY_KEY } from "@/app/(account)/setup/_setup/stages";
import { DESTINATION_COPY_KEY } from "./destinations";

export const navWords = () => wordsOf(["shell.workspace", ...Object.values(DESTINATION_COPY_KEY)]);
export type NavWords = ReturnType<typeof navWords>;
export const passWords = () => wordsOf(["setup.pass.started", ...Object.values(ROW_COPY_KEY)]);
export type PassWords = ReturnType<typeof passWords>;
export const partWords = () => wordsOf(["chrome.error.app.offline", "chrome.error.app.again", "chrome.error.part.line", "chrome.error.app.retry"]);
export type PartWords = ReturnType<typeof partWords>;
