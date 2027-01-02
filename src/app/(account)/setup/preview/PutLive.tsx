// One press and no second question: everything on the page can still be changed.
"use client";

import type React from "react";
import { useActionState } from "react";
import { putLiveAction } from "./actions";

export function PutLive({ action, refused }: { action: string; refused: string }): React.JSX.Element {
  const [answer, press, busy] = useActionState<boolean | null>(() => putLiveAction().catch((error: unknown) => {
    // Next's own redirect arrives as a throw; a server's fault carries a digest too, of another form.
    if (String((error as { digest?: unknown } | null)?.digest).startsWith("NEXT_")) throw error;
    return false;
  }), null);
  return (
    <form action={press} className="flex min-w-0 flex-col gap-2 max-sm:w-full">
      <button type="submit" className="btn btn-primary min-h-11 max-sm:w-full" disabled={busy} aria-busy={busy} data-testid="preview-put-live">
        {busy ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
        {action}
      </button>
      {answer === false && !busy ? <p role="alert" className="text-sm text-error">{refused}</p> : null}
    </form>
  );
}
