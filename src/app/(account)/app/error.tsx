// The /app error boundary; Next loads it with every app screen, so the screen and its registry import wait for a failure.
"use client";

import type React from "react";
import { lazy, Suspense } from "react";

const AppErrorBody = lazy(() => import("./_fallback/AppErrorBody"));

export default function AppError(p: { error: unknown; retry: () => void }): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <AppErrorBody error={p.error} retry={p.retry} />
    </Suspense>
  );
}
