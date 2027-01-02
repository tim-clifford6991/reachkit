// A payment that has not reached us yet: the screen reads its record again until it has.
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 5_000;

export function AskAgain(): null {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
