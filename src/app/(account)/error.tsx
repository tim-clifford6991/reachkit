// The account error boundary; Next loads it with every account page, so the screen and its registry import wait for a failure.
"use client";

import type React from "react";
import { Suspense } from "react";
import { lazyBody } from "@/app/_fallback/lazy-body";

const AccountErrorBody = lazyBody(() => import("./_fallback/AccountErrorBody"));

export default function AccountError(): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <AccountErrorBody />
    </Suspense>
  );
}
