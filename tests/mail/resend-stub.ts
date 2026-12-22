// The Resend SDK with its one network call answered by the test: payload, headers and key are the SDK's own.
import { Resend } from "resend";

type Answer = { status: number; headers: Record<string, string>; body: string };
type Request = (path: string, options?: { body?: string; headers?: Headers }) => Promise<unknown>;

const sdk = Resend.prototype as unknown as { fetchRequest: Request };
const real = sdk.fetchRequest;

function parsed(body: string): Record<string, unknown> | null {
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Answers every send; `null` restores the SDK. */
export function __setVendorTransportForTesting(answer: ((payload: string, key: string) => Promise<Answer>) | null): void {
  sdk.fetchRequest = answer === null ? real : async function (this: Resend, path, options = {}) {
    if (path !== "/emails") return real.call(this, path, options);
    const unread = { data: null, error: { name: "application_error", statusCode: null, message: "" }, headers: null };
    const got = await answer(options.body ?? "", options.headers?.get("Idempotency-Key") ?? "").catch(() => null);
    if (got === null) return unread;
    const { status, headers, body } = got;
    const data = parsed(body);
    if (status >= 300) return { data: null, error: { name: "application_error", statusCode: status, message: "", ...data }, headers };
    return data === null ? unread : { data, error: null, headers };
  };
}
