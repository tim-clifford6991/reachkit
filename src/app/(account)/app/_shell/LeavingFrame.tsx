// The frame around Settings › Account while setup is unfinished: the brand and the way back to setup, and nothing of
// the shell, whose every part states a website. Both links are full loads, so the app layout is drawn anew after setup.
import type React from "react";
import { Brand } from "@/app/_brand/Brand";
import { copy } from "@/lib/presentation/copy";
import { Surface } from "@/ui/layout";
import { CONNECT_ARMS } from "../../setup/frame";
import { SETUP_PATH } from "../../setup/gate";
import { ErrorWordsProvider } from "./error-words";
import { errorWords } from "./words";

export function LeavingFrame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="min-h-svh">
      <Surface arms={CONNECT_ARMS}>
        <div className="flex min-w-0 flex-col gap-4" data-testid="leaving-frame">
          <header className="flex min-h-11 min-w-0 items-center justify-between gap-2">
            <Brand href={SETUP_PATH} name={copy("chrome.wordmark")} />
            <a href={SETUP_PATH} className="btn btn-ghost min-h-11 shrink-0">
              {copy("mail.setupReminder.action")}
            </a>
          </header>
          <main className="min-w-0">
            <ErrorWordsProvider words={errorWords()}>{children}</ErrorWordsProvider>
          </main>
        </div>
      </Surface>
    </div>
  );
}
