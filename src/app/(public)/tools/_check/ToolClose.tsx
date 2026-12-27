// The one closing of every free tool: a line from the tool, then the next step with the visitor's website in its field.
// Where it leads is this file alone: today's free scan. The free first page takes over by changing the heading, the line,
// the form and the small words here.
import type React from "react";
import type { ToolTag } from "@/lib/analytics/ref";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { ScanForm } from "../../_landing/ScanForm";
import { scanFormWords } from "../../_landing/scan-form-words";
import { START_ID } from "../../_library/parts";

/** `site` is the website just checked, left out for the example; only it and the tool's tag go on. */
export function ToolClose(p: { tool?: ToolTag; site?: string; line?: CopyKey }): React.JSX.Element {
  return (
    <section id={START_ID} className="card bg-base-200" data-testid="tool-close">
      <div className="card-body grid grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-8 lg:p-10">
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-2xl">{copy("tools.next.heading")}</h2>
          {p.line === undefined ? null : <p>{copy(p.line)}</p>}
          <p>{copy("tools.next.line")}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <ScanForm key={p.site} tool={p.tool} words={scanFormWords()} initial={{ value: p.site }} />
          <p className="text-base-content/70 text-sm">{copy("tools.next.small")}</p>
        </div>
      </div>
    </section>
  );
}
