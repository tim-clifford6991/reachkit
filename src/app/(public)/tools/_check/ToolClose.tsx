// The one closing of every free tool: a line from the tool, then the next step with the visitor's website in its field.
// It leads where every other ask on the website leads.
import type React from "react";
import type { ToolTag } from "@/lib/analytics/ref";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { WebsiteField } from "../../_landing/WebsiteField";
import { START_ID } from "../../_library/parts";

/** `site` is the website just checked, left out for the example; only it and the tool's tag go on. `field` stands in where the browser alone knows the website. */
export function ToolClose(p: { tool?: ToolTag; site?: string; line?: CopyKey; field?: React.ReactNode }): React.JSX.Element {
  return (
    <section id={START_ID} className="card bg-base-200" data-testid="tool-close">
      <div className="card-body grid grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-8 lg:p-10">
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-2xl">{copy("flow.site.title")}</h2>
          {p.line === undefined ? null : <p>{copy(p.line)}</p>}
          <p>{copy("flow.site.lead")}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          {p.field ?? <WebsiteField tool={p.tool} domain={p.site} />}
          <p className="text-base-content/70 text-sm">{copy("flow.site.under")}</p>
        </div>
      </div>
    </section>
  );
}
