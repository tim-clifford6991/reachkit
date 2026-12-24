// Why a model call failed, and whether the vendor may bill it: read off the error's shape, never its text.
import { APIConnectionError, APIUserAbortError } from "@anthropic-ai/sdk/error";

/** Why a call came back without a conforming answer, in one closed word: the vendor's HTTP status, `funds`, `timeout`,
 *  `parse` (answers came back and none conformed) or `vendor`. Read off the error's shape, never its text, which
 *  can echo the request and its credentials. */
export type FailureClass = "funds" | "timeout" | "parse" | "vendor" | `http_${number}`;

/** Every error shape whose *name* says the request ran out of time —
 *  `@anthropic-ai/sdk`'s own class, the two undici raises under it, and
 *  the `AbortError` a fired `AbortSignal` produces. */
const TIMEOUT_ERROR_NAMES: ReadonlySet<string> = new Set([
  "APIConnectionTimeoutError",
  "ConnectTimeoutError",
  "HeadersTimeoutError",
  "BodyTimeoutError",
  "TimeoutError",
  "AbortError",
]);

/** Classified by the error's shape, not `instanceof`, since suites replace `@anthropic-ai/sdk` with their own mock.
 *  The status is read first; the SDK's timeout carries none and is known by its name or its one sentence. Out of
 *  credit is a 402 or a 400 naming the credit balance. A message is read and discarded: only the class is logged. */
export function failureClassOf(error: unknown): FailureClass {
  const shape = error as
    | { status?: unknown; name?: unknown; message?: unknown; constructor?: { name?: unknown } }
    | null
    | undefined;

  const status = shape?.status;
  if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) {
    const credit = status === 400 && typeof shape?.message === "string" && /credit balance/i.test(shape.message);
    return status === 402 || credit ? "funds" : `http_${status}`;
  }

  for (const candidate of [shape?.name, shape?.constructor?.name]) {
    if (typeof candidate === "string" && TIMEOUT_ERROR_NAMES.has(candidate)) return "timeout";
  }
  if (typeof shape?.message === "string" && /timed out|timeout/i.test(shape.message)) return "timeout";

  return "vendor";
}

/** The codes of a connection that was never made, and of one that broke while in use. */
const NEVER_CONNECTED: ReadonlySet<string> = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"]);
const DROPPED: ReadonlySet<string> = new Set(["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"]);

/** Whether a failed attempt may have reached the vendor. The SDK wraps the network's own error two causes deep; a
 *  connection that breaks while the answer is read is thrown bare; any other error that is not the SDK's is ours. */
export function mayHaveReached(error: unknown): boolean {
  const codes: unknown[] = [];
  for (let at = error, depth = 0; at instanceof Error && depth < 5; at = at.cause, depth++) codes.push((at as { code?: unknown }).code);
  const has = (set: ReadonlySet<string>) => codes.some((code) => typeof code === "string" && set.has(code));
  if (has(NEVER_CONNECTED)) return false;
  return failureClassOf(error) === "timeout" || error instanceof APIConnectionError || error instanceof APIUserAbortError || has(DROPPED);
}
