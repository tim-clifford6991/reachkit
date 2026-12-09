// Real visitors' page speed: the browser's beacon lands here, and only this server sends it on to PostHog.
import { captureAfterResponse } from "@/lib/analytics";
import { VITALS_MAX_BYTES, vitalsEvent } from "@/lib/analytics/vitals";

export async function POST(req: Request): Promise<Response> {
  // Every answer is the same empty 204, so a beacon never waits and a refusal says nothing.
  const declared = Number(req.headers.get("content-length") ?? 0);
  const event = declared > VITALS_MAX_BYTES ? null : vitalsEvent(req.headers, await req.text());
  if (event !== null) captureAfterResponse("web_vitals", { subject: "web_vitals", ...event });
  return new Response(null, { status: 204 });
}
