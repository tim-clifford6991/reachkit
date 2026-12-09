"use client";
// Keeps the page-speed reporter out of the scripts a page needs: it is fetched once the page is idle, and a failed fetch does nothing.
import { useEffect, useState, type ComponentType, type JSX } from "react";

export function WebVitals(): JSX.Element | null {
  const [Reporter, setReporter] = useState<ComponentType | null>(null);
  useEffect(() => {
    let gone = false;
    const start = (): void => {
      import("./vitals-reporter").then((m) => !gone && setReporter(() => m.VitalsReporter), () => {});
    };
    const idle = (): void => void ("requestIdleCallback" in window ? requestIdleCallback(start) : setTimeout(start, 1));
    if (document.readyState === "complete") idle();
    else addEventListener("load", idle, { once: true });
    return () => {
      gone = true;
      removeEventListener("load", idle);
    };
  }, []);
  return Reporter === null ? null : <Reporter />;
}
