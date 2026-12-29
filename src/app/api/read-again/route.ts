// Settings › Your business asks this while the website is being read again; the site is the session's, never the request's.
import { appAccount } from "@/app/(account)/app/_session/account";
import { adapter } from "../_adapter";

export const GET = adapter("GET /api/read-again", async (): Promise<Response> => {
  const found = await appAccount();
  if (!found.ok) return Response.json({ reading: false }, { status: 401 });
  const { siteId, domain } = found.account;
  const [{ readStands }, { readSiteProfile }] = await Promise.all([import("@/lib/site-profile/read-again"), import("@/lib/site-profile")]);
  const { state } = await readStands(siteId, (await readSiteProfile(domain))?.refreshedAt ?? null);
  return Response.json({ reading: state === "reading" });
});
