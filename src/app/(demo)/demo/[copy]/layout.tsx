// SPEC §4 — the live demo: ReachKit's own account drawn in the /app frame from a stored copy, so a visitor costs no read.
import type React from "react";
import type { Metadata } from "next";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { copy } from "@/lib/presentation/copy";
import { now } from "@/lib/config/now";
import ReachKitDocument from "@/app/_root/document";
import { Frame } from "@/app/(account)/app/_shell/Frame";
import { readingShell } from "@/app/(account)/app/_shell/slots";
import { formatShortDay } from "@/app/(account)/app/_shell/format";
import { ReadOnly } from "@/app/(account)/app/_shell/writable";
import { enterDemo, requireSetUpAccount } from "@/app/(account)/app/_session/account";

export const metadata: Metadata = { title: copy("chrome.wordmark"), robots: { index: false } };

// Hourly, so "today" on a quiet demo is never a day behind; each refresh is one render, never one per visitor.
export const dynamic = "force-static";
export const revalidate = 3600;

// No copy at build: each page renders on its first request, so a deploy never waits on the live database.
export function generateStaticParams(): { copy: string }[] {
  return [];
}

export default async function DemoLayout({ children }: { children: React.ReactNode }): Promise<React.JSX.Element> {
  enterDemo();
  const { timeZone } = await requireSetUpAccount();
  const asOf = formatShortDay(now(), timeZone);

  // No `BrowserZone`: it writes the visitor's zone onto the account.
  return (
    <ReachKitDocument>
      <NuqsAdapter>
        <ReadOnly>
          <Frame nonce={undefined} shell={readingShell()}>
            <div className="alert alert-vertical sm:alert-horizontal text-sm" data-testid="demo-bar">
              <div>
                <p className="font-semibold">{copy("demo.bar.label")}</p>
                <p className="sm:hidden">{copy("demo.bar.line.short", { asOf })}</p>
                <p className="max-sm:hidden">{copy("demo.bar.line", { asOf })}</p>
              </div>
              <a href="/scan" className="btn btn-primary">
                {copy("chrome.cta.scan")}
              </a>
            </div>
            {children}
          </Frame>
        </ReadOnly>
      </NuqsAdapter>
    </ReachKitDocument>
  );
}
