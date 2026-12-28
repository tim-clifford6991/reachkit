// The one website field every public page asks with: the free page's once it is open, the free scan's until then.
import type React from "react";
import { Suspense } from "react";
import type { ToolTag } from "@/lib/analytics/ref";
import { flowOpen, turned } from "@/lib/free-page/turn";
import { PageForm } from "./PageForm";
import { ScanForm, ScanFormFromQuery, type LandingSearchParams } from "./ScanForm";
import { scanFormWords } from "./scan-form-words";

/** `domain` is a website already known, kept in the field; `initial` a refusal a per-request page hands in; `tool` the free tool this field closes. */
export function WebsiteField(p: { hero?: boolean; domain?: string; initial?: LandingSearchParams; tool?: ToolTag }): React.JSX.Element {
  const words = scanFormWords();
  if (flowOpen()) {
    const { fieldLabel, placeholder, problem } = words;
    const wrong = p.initial?.problem;
    return (
      <PageForm
        key={p.domain}
        hero={p.hero}
        tool={p.tool}
        words={{ fieldLabel, placeholder, submit: turned("landing.submit.label") }}
        value={p.domain ?? p.initial?.value}
        problem={wrong !== undefined && Object.hasOwn(problem, wrong) ? problem[wrong as keyof typeof problem] : undefined}
      />
    );
  }
  if (!p.hero || p.initial !== undefined) return <ScanForm key={p.domain} hero={p.hero} tool={p.tool} initial={p.initial ?? { value: p.domain }} words={words} />;
  return (
    <Suspense fallback={<ScanForm hero words={words} />}>
      <ScanFormFromQuery hero words={words} />
    </Suspense>
  );
}
