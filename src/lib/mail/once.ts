// A once-only mail takes its stamp before the send, so two runs cannot both send it, and a mail that did not leave
// gives the stamp back for the next run. The vendor's 24-hour key stays the backstop.
import type { SendResult } from "./send";

/** `taken` where another run holds the stamp; otherwise the send's own result. */
export async function sendOnce(a: {
  /** A conditional update that sets the stamp; true only for the run that set it. */
  claim: () => Promise<boolean>;
  send: () => Promise<SendResult>;
  /** Clears the stamp, guarded on the value this run wrote. */
  release: () => Promise<void>;
  kind: string;
  subjectId: string;
}): Promise<SendResult | { sent: false; reason: "taken" }> {
  if (!(await a.claim())) return { sent: false, reason: "taken" };
  let result: SendResult = { sent: false, reason: "not-composable" };
  try {
    result = await a.send();
    return result;
  } finally {
    if (!result.sent) {
      await a.release().catch((error: unknown) => {
        console.warn(JSON.stringify({ event: "mail_release_failed", kind: a.kind, subjectId: a.subjectId, detail: String(error) }));
      });
    }
  }
}
