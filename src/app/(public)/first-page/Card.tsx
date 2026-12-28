// The one card a step of the free first page stands on, before the page is there.
import type React from "react";
import Link from "next/link";
import { CircleOff } from "lucide-react";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { copy } from "@/lib/presentation/copy";
import { Surface } from "@/ui/layout";

/** The steps before the page and after the payment ask one thing: the header sells nothing beside them. */
export const NoSale = (p: { children: React.ReactNode }): React.JSX.Element => <div data-no-sale className="contents">{p.children}</div>;

export function StepCard(p: { children: React.ReactNode; testId: string }): React.JSX.Element {
  return (
    <NoSale><Surface arms={{ compact: { kind: "columns", count: 1 }, medium: { kind: "same-as-below" }, wide: { kind: "same-as-below" } }}>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-12 sm:py-16">
        <section className="card bg-base-100 shadow-(--shadow-card)" data-testid={p.testId}>
          <div className="card-body gap-4">{p.children}</div>
        </section>
      </main>
    </Surface></NoSale>
  );
}

/** A website with no free page to give or to sell: removed, or a customer's already. One set of words, so a stranger learns neither. */
export function NoneHere(): React.JSX.Element {
  const actions = (
    <>
      <Link href="/signin" className="btn btn-primary">{copy("flow.none.sign-in")}</Link>
      <Link href="/first-page" className="btn btn-ghost">{copy("flow.another-site")}</Link>
    </>
  );
  return <NoSale><QuietPage icon={CircleOff} heading={copy("flow.none.title")} lines={[copy("flow.none.line")]} actions={actions} testId="flow-none" /></NoSale>;
}
