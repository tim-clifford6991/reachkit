"use client";
// A link into a tab: only its loading screen is prefetched until a pointer is on it, since a full prefetch at rest renders every tab on screen.
import type React from "react";
import { useState } from "react";
import Link, { useLinkStatus } from "next/link";

export function IntentLink(p: Omit<React.ComponentProps<typeof Link>, "prefetch" | "onPointerEnter" | "onPointerLeave">): React.JSX.Element {
  const [intent, setIntent] = useState(false);
  // Pointer events cover hover and touch, and a lifted finger leaves, so a tapped link does not stay a full prefetch.
  return <Link {...p} prefetch={intent ? true : "auto"} onPointerEnter={() => setIntent(true)} onPointerLeave={() => setIntent(false)} />;
}

/** What waits inside a pressed link. Two links to one route that differ only by their query share its loading screen, so Next never shows it between them. */
export function PressedWait(p: { children: React.ReactNode }): React.JSX.Element {
  const { pending } = useLinkStatus();
  return <span className={pending ? "skeleton grid *:opacity-0" : "contents"}>{p.children}</span>;
}
