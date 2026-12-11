// SPEC §7 — a lead's free page at its own unlisted link, beside the offer. `noindex`, no canonical and no sitemap entry: the row's
// `indexable: false` says so to the head and the sitemap, and `next.config.ts` adds the header. A removed domain is sent to its report
// address, which answers its removal at 410 as it does for the report itself.
import { connection } from "next/server";
import type React from "react";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { publicMetadata } from "../../_seo/metadata";
import { resolveFirstPage } from "./state";
import { FirstPageView } from "./view";

// Rendered per request (`connection()` below), so its scripts carry the nonce the middleware's policy names.
export const instant = false;

/** One read a request, shared by the head and the page. */
const stateFor = cache(resolveFirstPage);

export async function generateMetadata({ params }: { params: Promise<{ leadId: string }> }): Promise<Metadata> {
  const state = await stateFor((await params).leadId);
  const seo = PUBLIC_ROUTE_SEO.firstPage;
  // The row's pattern, not the address: the id is the link's only secret, so no canonical restates it.
  if (state === null) return { robots: { index: false, follow: false } };
  return publicMetadata({ seo, path: seo.route, vars: { domain: state.domain } });
}

export default async function FirstPagePage({ params }: { params: Promise<{ leadId: string }> }): Promise<React.JSX.Element> {
  await connection();
  const state = await stateFor((await params).leadId);
  if (state === null) notFound();
  if (state.kind === "removed") redirect(`/scan/${state.domain}`);
  const view = <FirstPageView state={state} />;
  // A paid state marks itself, so the chrome drops the banner and the header leads to the app.
  return state.kind === "yours" || state.kind === "live" ? <div data-paid className="contents">{view}</div> : view;
}
