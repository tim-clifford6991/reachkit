// The one website field every public page asks with: the free page's.
import type React from "react";
import type { ToolTag } from "@/lib/analytics/ref";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { DomainProblem } from "@/lib/scan/domain";
import { PageForm } from "./PageForm";

/** One written line per `DomainProblem`. */
const PROBLEM = {
  empty: "landing.problem.empty",
  not_a_hostname: "landing.problem.not-a-hostname",
  ip_literal: "landing.problem.ip-literal",
  no_public_suffix: "landing.problem.no-public-suffix",
  too_long: "landing.problem.too-long",
} as const satisfies Record<DomainProblem, CopyKey>;

/** What was typed and what is wrong with it. */
export interface RefusedWebsite {
  readonly problem: DomainProblem;
  readonly value: string;
}

export const websiteWords = () => ({ fieldLabel: copy("landing.field.label"), placeholder: copy("landing.field.placeholder"), submit: copy("flow.site.button") });

/** `domain` is a website already known, kept in the field; `initial` a refusal a per-request page hands in; `tool` the free tool this field closes. */
export function WebsiteField(p: { hero?: boolean; domain?: string; initial?: RefusedWebsite; tool?: ToolTag }): React.JSX.Element {
  return (
    <PageForm
      key={p.domain}
      hero={p.hero}
      tool={p.tool}
      words={websiteWords()}
      value={p.domain ?? p.initial?.value}
      problem={p.initial === undefined ? undefined : copy(PROBLEM[p.initial.problem])}
    />
  );
}
