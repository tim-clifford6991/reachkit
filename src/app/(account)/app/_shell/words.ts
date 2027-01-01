// The shell's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import { ROW_COPY_KEY } from "@/app/(account)/setup/_setup/stages";
import { DESTINATION_COPY_KEY } from "./destinations";

export const navWords = () => wordsOf(["shell.workspace", "shell.nav.business.short", ...Object.values(DESTINATION_COPY_KEY)]);
export type NavWords = ReturnType<typeof navWords>;
export const passWords = () => wordsOf(["setup.pass.started", ...Object.values(ROW_COPY_KEY)]);
export type PassWords = ReturnType<typeof passWords>;
export const firstPageWords = () =>
  wordsOf([
    "shell.onboarding.first-page", "shell.onboarding.completed", "shell.onboarding.completed-line", "shell.onboarding.next-line", "shell.onboarding.next-unwritten-line", "shell.onboarding.close",
    "shell.onboarding.unwritten", "shell.onboarding.unwritten-line",
    "shell.pass-step.done", "shell.pass-step.now", "shell.pass-step.next",
    "overview.first-day.mail", "settings.answer.refused", ...Object.values(ROW_COPY_KEY),
  ]);
export type FirstPageWords = ReturnType<typeof firstPageWords>;
export const partWords = () => wordsOf(["chrome.error.app.offline", "chrome.error.app.again", "chrome.error.part.line", "chrome.error.app.retry"]);
export type PartWords = ReturnType<typeof partWords>;
export const errorWords = () =>
  wordsOf([
    "chrome.error.eyebrow", "chrome.error.app.title", "chrome.error.app.line", "chrome.error.app.retry", "chrome.error.app.offline",
    "chrome.error.app.again", "chrome.error.app.code", "chrome.back-to-overview",
  ]);
export type ErrorWords = ReturnType<typeof errorWords>;
