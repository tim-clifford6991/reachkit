"use client";
// Real visitors' load times, sent once per page view to our own `/vitals`; nothing is stored in the browser, the sample included.
// Loaded on demand by `./web-vitals.tsx`; web-vitals observes with buffered entries, so a late start still reads LCP and TTFB.
import { useEffect } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { WEB_VITALS_SAMPLE } from "@/lib/config/constants/ui";

type Reading = { lcp?: number; inp?: number; ttfb?: number; nav?: "back_forward" };

const sampled = typeof window !== "undefined" && Math.random() < WEB_VITALS_SAMPLE;
let reading: Reading = {};

// Stable reference, as the hook asks, so no metric is reported twice; a soft navigation's reading belongs to another route.
const keep: Parameters<typeof useReportWebVitals>[0] = (metric) => {
  if (!sampled || metric.navigationType === "soft-navigation") return;
  const key = ({ LCP: "lcp", INP: "inp", TTFB: "ttfb" } as const)[metric.name as "LCP" | "INP" | "TTFB"];
  if (key !== undefined) reading[key] = Math.round(metric.value);
  if (metric.navigationType === "back-forward" || metric.navigationType === "back-forward-cache") reading.nav = "back_forward";
};

export function VitalsReporter(): null {
  useReportWebVitals(keep);
  useEffect(() => {
    if (!sampled) return;
    const path = location.pathname.slice(0, 200);
    // Added after the hook's own capture-phase listeners, so the final LCP and INP land first.
    const send = (): void => {
      if (document.visibilityState !== "hidden") return;
      document.removeEventListener("visibilitychange", send);
      if (Object.keys(reading).some((k) => k !== "nav")) navigator.sendBeacon("/vitals", JSON.stringify({ path, ...reading }));
      reading = {};
    };
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, []);
  return null;
}
