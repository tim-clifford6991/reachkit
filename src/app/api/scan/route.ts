// The address the website field once posted to. A tab opened before, and a form sent without JavaScript, still land on it; each is led to the free page's first step.
import { recordRequest } from "../_log";

/** What was typed, or `null` where the body carries no `value`. */
async function typed(request: Request): Promise<{ value: string; form: boolean } | null> {
  const type = request.headers.get("content-type") ?? "";
  const json = type.includes("application/json");
  if (!json && !type.includes("application/x-www-form-urlencoded") && !type.includes("multipart/form-data")) return null;
  try {
    const value: unknown = json ? ((await request.json()) as { value?: unknown } | null)?.value : (await request.formData()).get("value");
    return typeof value === "string" ? { value, form: !json } : null;
  } catch {
    return null;
  }
}

function answer(request: Request, body: Awaited<ReturnType<typeof typed>>): Response {
  if (body === null) return Response.json({ error: "malformed request body" }, { status: 400 });
  // `URLSearchParams` also takes half an emoji, which the cut can leave and `encodeURIComponent` throws on.
  const location = `/first-page?${new URLSearchParams({ website: body.value.slice(0, 300) })}`;
  return body.form ? Response.redirect(new URL(location, request.url).toString(), 303) : Response.json({ ok: true, location });
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = Date.now();
  const body = await typed(request);
  const response = answer(request, body);
  recordRequest({ routeId: "POST /api/scan", status: response.status, outcome: body === null ? "malformed" : "free_page", durationMs: Date.now() - startedAt });
  return response;
}
