// Why a model call failed, and whether the vendor may bill it: read off the error's shape, never its text.

/** Why a call came back without a conforming answer, in one closed word: the vendor's HTTP status, `funds`, `timeout`,
 *  `stopped` (we cancelled it: our own clock ran out, or another call had answered), `parse` (answers came back and
 *  none conformed) or `vendor`. Read off the error's shape, never its text, which
 *  can echo the request and its credentials. */
export type FailureClass = "funds" | "timeout" | "stopped" | "parse" | "vendor" | `http_${number}`;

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
export function failureClassOf(error: unknown, weStopped = false): FailureClass {
  const shape = error as
    | { status?: unknown; name?: unknown; message?: unknown; constructor?: { name?: unknown } }
    | null
    | undefined;

  const status = shape?.status;
  if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) {
    const credit = status === 400 && typeof shape?.message === "string" && /credit balance/i.test(shape.message);
    return status === 402 || credit ? "funds" : `http_${status}`;
  }

  if (weStopped) return "stopped";

  for (const candidate of [shape?.name, shape?.constructor?.name]) {
    if (typeof candidate === "string" && TIMEOUT_ERROR_NAMES.has(candidate)) return "timeout";
  }
  if (typeof shape?.message === "string" && /timed out|timeout/i.test(shape.message)) return "timeout";

  return "vendor";
}

/** The codes of a connection that was never made. */
const NEVER_CONNECTED: ReadonlySet<string> = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"]);

/** Whether the vendor may bill a failed attempt: not where it answered with an HTTP error, nor where no connection was
 *  made, whose code sits two causes deep in the SDK's error. Anything else may have run, a reply cut short included. */
export function mayHaveReached(error: unknown): boolean {
  const failure = failureClassOf(error);
  if (failure === "funds" || failure.startsWith("http_")) return false;
  for (let at = error, depth = 0; at instanceof Error && depth < 5; at = at.cause, depth++) {
    const { code } = at as { code?: unknown };
    if (typeof code === "string" && NEVER_CONNECTED.has(code)) return false;
  }
  return true;
}
