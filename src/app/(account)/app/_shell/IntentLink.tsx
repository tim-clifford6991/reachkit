"use client";
// A link into a tab: only its loading screen is prefetched until a pointer is on it, since a full prefetch at rest renders every tab on screen.
import type React from "react";
import { useState } from "react";
import Link from "next/link";

export function IntentLink(p: Omit<React.ComponentProps<typeof Link>, "prefetch" | "onPointerEnter" | "onPointerLeave">): React.JSX.Element {
  const [intent, setIntent] = useState(false);
  // Pointer events cover hover and touch, and a lifted finger leaves, so a tapped link does not stay a full prefetch.
  return <Link {...p} prefetch={intent ? true : "auto"} onPointerEnter={() => setIntent(true)} onPointerLeave={() => setIntent(false)} />;
}
