// SPEC §7 — a lead's free page at its own unlisted link, beside the offer. `noindex`, no canonical and no sitemap entry: the row's
// `indexable: false` says so to the head and the sitemap, and `next.config.ts` adds the header. A removed domain is sent to its report
// address, which answers its removal at 410 as it does for the report itself.
import type React from "react";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { publicMetadata } from "../../_seo/metadata";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { CHECKOUT_QUERY_KEY } from "@/lib/account/identity/addresses";
import { exampleState } from "@/lib/free-page/example";
import { noteOpened } from "@/lib/free-page/owners";
import { markOf } from "@/lib/free-page/state";
import { isOwn, OWN_KEY } from "@/lib/free-page/visit";
import { NoneHere, NoSale } from "../Card";
import { FlowView, SetupWaits } from "./flow";
import { resolveFirstPage } from "./state";
import { FirstPageView } from "./view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The tab's title moves with the page: whoever waits is often in another tab. */
const FLOW_TITLE = { writing: "flow.wait.meta", page: "flow.page.meta", ask: "flow.site.meta", kept: "flow.site.meta", failed: "flow.site.meta", setup: "flow.site.meta", taken: "flow.site.meta" } as const satisfies Record<string, CopyKey>;

/** One read a request, shared by the head and the page. */
const stateFor = cache(resolveFirstPage);

export async function generateMetadata({ params }: { params: Promise<{ leadId: string }> }): Promise<Metadata> {
  const state = await stateFor((await params).leadId);
  const seo = PUBLIC_ROUTE_SEO.firstPage;
  // The row's pattern, not the address: the id is the link's only secret, so no canonical restates it.
  if (state === null) return { robots: { index: false, follow: false } };
  if (state.kind === "flow" || state.kind === "setup" || state.kind === "taken") return { ...publicMetadata({ seo, path: seo.route, vars: { domain: state.domain } }), title: copy(FLOW_TITLE[state.kind === "flow" ? state.standing.kind : state.kind]) };
  return publicMetadata({ seo, path: seo.route, vars: { domain: state.domain } });
}

export default async function FirstPagePage({ params, searchParams }: { params: Promise<{ leadId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.JSX.Element> {
  const { leadId } = await params;
  const state = await stateFor(leadId);
  if (state === null) notFound();
  if (state.kind === "removed") redirect(`/scan/${state.domain}`);
  if (state.kind === "taken") return <NoneHere />;
  if (state.kind === "setup") return <NoSale><SetupWaits first={state.first} /></NoSale>;
  if (state.kind === "flow") {
    const example = exampleState(leadId) !== null;
    if (state.email === null && !example) await noteOpened(state.leadId);
    const query = await searchParams, token = query[OWN_KEY];
    // The address is drawn for the person who gave it alone; an example has no other reader.
    const own = typeof token === "string" && isOwn(state.leadId, token) ? token : example ? "example" : null;
    const view = <FlowView state={state} own={own} at={markOf(state)} checkout={query[CHECKOUT_QUERY_KEY]} />;
    return state.standing.kind === "page" ? view : <NoSale>{view}</NoSale>;
  }
  const view = <FirstPageView state={state} />;
  // A paid state marks itself, so the chrome drops the banner and the header leads to the app.
  return state.kind === "yours" || state.kind === "waits" || state.kind === "live" ? <div data-paid className="contents">{view}</div> : view;
}
