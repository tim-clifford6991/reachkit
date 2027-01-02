// BUILD §9 — what every cached route of a host but its articles answers by: the site the host names, drawn once and then
// served from the cache until a writer clears the host's or the site's tag (`invalidateHosted`), at most to the hour's end.
import { HOSTED_GONE_STATUS } from "@/lib/config/constants";
import { readingIn } from "@/lib/presentation/copy/reader";
import { taggedForHosted } from "@/lib/publish/destinations/hosted";
import { emptyDocument } from "./hosted-page/[[...slug]]/gone";
import { resolveHost, unavailableResponse, type HostDisposition } from "./resolve-host";

export const HTML = { "Content-Type": "text/html; charset=utf-8" };

/** `page` says the address is a page, so a host with no site answers a document rather than nothing. Every read under
 *  `draw` throws where it fails: the answer is then 503, which the platform serves and never keeps. */
export async function cachedAnswer(host: string, draw: (site: Extract<HostDisposition, { kind: "site" }>) => Promise<Response>, { page = false } = {}): Promise<Response> {
  try {
    const at = await resolveHost(host);
    if (at.kind === "unavailable") return unavailableResponse();
    await taggedForHosted({ host, siteId: at.kind === "unknown" ? undefined : at.siteId });
    if (at.kind !== "site") return page ? new Response(await emptyDocument(host), { status: at.kind === "gone" ? HOSTED_GONE_STATUS : 404, headers: HTML }) : new Response(null, { status: 404 });
    const answer = await readingIn(() => draw(at));
    // The picture renderer asks browsers to keep its picture a year, which no clear could reach.
    answer.headers.delete("Cache-Control");
    return answer;
  } catch (error) {
    console.warn(JSON.stringify({ event: "hosted_unavailable", host, detail: String(error) }));
    return unavailableResponse();
  }
}
