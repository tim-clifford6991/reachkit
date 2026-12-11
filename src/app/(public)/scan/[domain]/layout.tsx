import type React from "react";

// The address is awaited above `loading.tsx`'s boundary, so each report is kept as its own copy, not a shared skeleton.
export default async function ReportLayout(props: { children: React.ReactNode; params: Promise<{ domain: string }> }): Promise<React.ReactNode> {
  await props.params;
  return props.children;
}
