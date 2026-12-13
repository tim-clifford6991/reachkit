import type React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Page, { generateMetadata as metadataOf } from "@/app/(account)/app/draft/[draftId]/page";
import { demoDraftIds, readDraft } from "@/app/(account)/app/draft/[draftId]/provider";
import { enterDemo } from "@/app/(account)/app/_session/account";

type Props = { params: Promise<{ draftId: string }> };

export async function generateStaticParams(): Promise<{ draftId: string }[]> {
  return (await demoDraftIds()).map((draftId) => ({ draftId }));
}

export function generateMetadata(p: Props): Promise<Metadata> {
  enterDemo();
  return metadataOf(p);
}

// A draft planned after the build renders on its first request; an id the demo site does not hold is a 404, cached like any page.
export default async function DemoDraftPage(p: Props): Promise<React.JSX.Element> {
  enterDemo();
  if ((await readDraft((await p.params).draftId)) === null) notFound();
  return <Page params={p.params} />;
}
