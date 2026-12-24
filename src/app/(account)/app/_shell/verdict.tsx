// A page's label as Pages Live and the page's own screen draw it: one badge, icon and word per label.
// A leaf, so the client page screen can draw it.
import type React from "react";
import { Check, Clock, Minus, TrendingUp, type LucideIcon } from "lucide-react";
import type { CopyKey } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import type { Label } from "@/lib/opportunities/verdicts/types";

// Green marks the two good labels; the word and icon still carry the meaning, never the colour alone.
export const LABEL = {
  working: { key: "pages.label.working", icon: Check, tone: "badge-success" },
  climbing: { key: "pages.label.climbing", icon: TrendingUp, tone: "badge-success" },
  too_early: { key: "pages.label.too_early", icon: Clock, tone: "" },
  not_moving: { key: "pages.label.not_moving", icon: Minus, tone: "" },
} as const satisfies Readonly<Record<Label, { key: CopyKey; icon: LucideIcon; tone: string }>>;
export const LABEL_KEYS = Object.values(LABEL).map((label) => label.key);

export function LabelBadge(p: { label: Label; className?: string; testId?: string; words: Words<(typeof LABEL_KEYS)[number]> }): React.JSX.Element {
  const { key, icon: Icon, tone } = LABEL[p.label];
  return (
    <span className={`badge badge-soft gap-1 ${tone} ${p.className ?? ""}`} data-testid={p.testId}>
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      {p.words[key]}
    </span>
  );
}
