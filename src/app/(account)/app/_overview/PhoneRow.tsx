// A phone's row on an Overview detail: the whole row is the page's link where it has one.
import type React from "react";
import Link from "next/link";

export function PhoneRow(p: { href: string | null; className: string; testId: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <li className={`list-row min-w-0 p-0 ${p.className}`} data-testid={p.testId}>
      {p.href === null ? (
        <div className="list-col-grow flex min-w-0 flex-col gap-1 p-4">{p.children}</div>
      ) : (
        <Link className="list-col-grow flex min-h-11 min-w-0 flex-col gap-1 p-4" href={p.href}>
          {p.children}
        </Link>
      )}
    </li>
  );
}
