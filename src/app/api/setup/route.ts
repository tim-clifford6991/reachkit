// src/app/api/setup/route.ts — BUILD §4.3, SPEC §5: saving Site finishes setup. A transport adapter: it parses the body
// to the closed `SetupSubmission` shape, calls `completeSetup()` and maps the answer to a response.
//
// **`siteId` is never read from the request body.** It comes from the account behind the session, through the store.
import { adapter } from "../_adapter";
import { completeSetup, type SetupSubmission } from "@/app/(account)/setup/submit";
import { setupStore } from "@/app/(account)/setup/_setup/provider";
import { currentSession } from "@/lib/account/identity";

const BAD_REQUEST = 400;
const UNAUTHENTICATED = 401;
const REFUSED = 422;

/** The one save's name on the wire; any other is a step a tab opened before setup had two still sends, and is not saved. */
const FINISH = "finish";

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** Narrows an unknown body to `SetupSubmission`. A member the type does not name is dropped, never forwarded. */
function parseSubmission(body: unknown): SetupSubmission | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if ((b.step !== undefined && b.step !== FINISH) || typeof b.domain !== "string") return null;
  const locale = text(b.locale), place = text(b.place);
  const label = text((b.destination as { label?: unknown } | null | undefined)?.label);
  return {
    domain: b.domain,
    timezone: text(b.timezone) ?? null,
    ...(locale === undefined ? {} : { locale }),
    ...(place === undefined ? {} : { place }),
    ...(label === undefined ? {} : { label }),
  };
}

export const POST = adapter("POST /api/setup", async (request: Request): Promise<Response> => {
  const session = await currentSession();
  if (session === null) {
    return Response.json({ error: "unauthenticated" }, { status: UNAUTHENTICATED });
  }

  const submission = parseSubmission(await request.json().catch(() => null));
  if (submission === null) {
    return Response.json({ error: "malformed_body" }, { status: BAD_REQUEST });
  }

  const result = await completeSetup(setupStore(), { userId: session.userId, submission });
  return Response.json(result, { status: result.ok ? 200 : REFUSED });
});
