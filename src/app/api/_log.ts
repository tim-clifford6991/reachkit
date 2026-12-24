// src/app/api/_log.ts — BUILD §11
//
// The one structured request log line every `src/app/api/**` route emits:
// route id, status, duration and — where one exists — scan id. Never a
// payload, never a request body, never a header value. The allow-list below
// is the whole line; a field that is not one of these six cannot be added
// without editing this file.
//
// `console.log` is the channel, the same one `src/lib/scan/admission.ts`
// uses. Reversal cost if a logging seam lands: one call site.

export interface RequestLine {
  readonly routeId: string;
  readonly status: number;
  readonly durationMs: number;
  /** Present only where the route has one. */
  readonly scanId?: string;
  /** A handle from the route's own closed set, where the status alone does not say what happened. */
  readonly outcome?: string;
}

export function lineFor(line: RequestLine): Record<string, unknown> {
  const out: Record<string, unknown> = {
    event: "request",
    routeId: line.routeId,
    status: line.status,
    durationMs: line.durationMs,
  };
  if (line.scanId !== undefined) out.scanId = line.scanId;
  if (line.outcome !== undefined) out.outcome = line.outcome;
  return out;
}

export function recordRequest(line: RequestLine): void {
  console.log(JSON.stringify(lineFor(line)));
}
