// SPEC §5 — Site, setup's one question. The founder is read before anything streams, so a request with no session is still redirected;
// the rest is read behind the step's own skeleton.
import type React from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { BusinessForm } from "./BusinessForm";
import { StartFrame } from "@/app/(public)/website-setup/StartFrame";
import { readSetupScreen, setsUpHomepage, startedSite } from "./_setup/provider";
import { SetupForm } from "./SetupForm";
import { SetupSkeleton } from "./SetupSkeleton";
import { businessWords, setupWords } from "./words";
import { copy } from "@/lib/presentation/copy";

/** /setup's own `<title>`. Without it this screen announced nothing at all — the `(account)`
 * layout's fallback is the floor, not the name of this screen. */
export const metadata: Metadata = { title: copy("meta.app.setup.title") };

export default async function SetupPage(): Promise<React.JSX.Element> {
  if (await setsUpHomepage()) {
    return (
      <StartFrame at={2} account>
        <BusinessForm known={await startedSite()} words={businessWords()} />
      </StartFrame>
    );
  }
  return (
    <Suspense fallback={<SetupSkeleton />}>
      <Site />
    </Suspense>
  );
}

async function Site(): Promise<React.JSX.Element> {
  return <SetupForm model={await readSetupScreen()} words={setupWords()} />;
}
