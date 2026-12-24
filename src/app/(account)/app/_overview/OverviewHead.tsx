// SPEC §4 (board Main) — the head of Overview: the week and the day, whether
// anything needs the customer, and in one line when this week's pages were chosen.
import type React from "react";
import Link from "next/link";

export function OverviewHead(p: {
  /** `null` where the week and the day are the title. */
  eyebrow: string | null;
  title: string;
  /** The one control a page that needs the customer carries; `null` otherwise. */
  action: { label: string; href: string } | null;
  lead: string | null;
}): React.JSX.Element {
  return (
    <header className="flex min-w-0 flex-col gap-1.5" data-testid="overview-head">
      {p.eyebrow === null ? null : (
        <p className="eyebrow" data-testid="overview-head-eyebrow">
          {p.eyebrow}
        </p>
      )}
      <h1 className="min-w-0">{p.title}</h1>
      {p.lead === null ? null : (
        <p className="min-w-0 text-base-content/70" data-testid="overview-head-lead">
          {p.lead}
        </p>
      )}
      {p.action === null ? null : (
        <Link className="btn btn-soft btn-warning btn-sm min-h-11 self-start" href={p.action.href}>
          {p.action.label}
        </Link>
      )}
    </header>
  );
}
