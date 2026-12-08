// "Copy the Page": one clipboard item, the hosted bytes as HTML and the stored markdown as text, so a rich editor and a plain field
// each paste their own. A Client Component only for the clipboard; its words are resolved on the server so no registry ships here.
"use client";

import type React from "react";
import { useState } from "react";
import { Copy } from "lucide-react";

/** How long the done label holds before the button reads its verb again. */
const DONE_MS = 4000;

export function CopyPage(p: {
  html: string;
  markdown: string;
  words: { label: string; copied: string; done: string; failed: string };
}): React.JSX.Element {
  const [said, setSaid] = useState<"done" | "failed" | null>(null);

  async function copyPage(): Promise<void> {
    try {
      // No clipboard, an insecure origin or no `ClipboardItem` is a failure the reader is told about, never a silent nothing.
      if (typeof ClipboardItem === "undefined" || navigator.clipboard?.write === undefined) throw new Error("no clipboard");
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([p.html], { type: "text/html" }),
          "text/plain": new Blob([p.markdown], { type: "text/plain" }),
        }),
      ]);
      setSaid("done");
      setTimeout(() => setSaid(null), DONE_MS);
    } catch {
      setSaid("failed");
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <button type="button" className="btn btn-soft btn-primary w-full sm:w-auto" onClick={() => void copyPage()} data-testid="first-page-copy">
        <Copy size={16} strokeWidth={1.75} aria-hidden />
        {said === "done" ? p.words.copied : p.words.label}
      </button>
      <p role="status" className="text-base-content/70 min-w-0 text-sm">
        {said === "done" ? p.words.done : said === "failed" ? p.words.failed : ""}
      </p>
    </div>
  );
}
