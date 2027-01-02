// SPEC §3 — a website's first step: who starts it. Nothing links here until its public page does.
import type React from "react";
import type { Metadata } from "next";
import { businessWords } from "@/app/(account)/setup/words";
import { wordsOf } from "@/lib/presentation/copy";
import { staticMetadata } from "../../_seo/metadata";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { StartFrame } from "../StartFrame";
import { StartForm } from "./StartForm";

// Per request: its scripts carry the request's nonce, as on every page that answers what a visitor typed.
export const dynamic = "force-dynamic";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.websiteStart);

const startWords = () => ({
  ...businessWords(),
  ...wordsOf([
    "chrome.footer.contact.address", "site.help.line", "site.start.title", "site.start.line", "site.start.email", "site.start.email.note", "site.start.locale.note",
    "site.start.free", "site.start.action", "site.start.refused.email", "site.start.refused.saved", "site.start.refused.limit",
  ]),
});
export type StartWords = ReturnType<typeof startWords>;

export default function StartPage(): React.JSX.Element {
  return (
    <StartFrame>
      <StartForm words={startWords()} />
    </StartFrame>
  );
}
