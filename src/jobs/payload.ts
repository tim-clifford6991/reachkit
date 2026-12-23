// src/jobs/payload.ts — BUILD §11
//
// Reading the fields a job's own idempotency key names out of an event
// payload. An at-least-once platform can deliver anything; a job that read
// `data.scanId` as `unknown` and passed it on would push a malformed
// subject into the engine. These two readers refuse instead.
import type { JobInput } from "./types";

export function requiredString(input: JobInput, field: string): string {
  const value = input.data[field];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`src/jobs/payload.ts: event payload is missing a string "${field}".`);
  }
  return value;
}
