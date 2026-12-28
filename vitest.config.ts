import path from "node:path";
import { defineConfig } from "vitest/config";
import { LIVE_SCHEMA_TESTS } from "./scripts/live-schema-tests.mjs";

/** Which share of the layout suite this runner holds: `n/m` of the sweep's cases, `rest`, or all of it. */
const LAYOUT_PART = process.env.RK_LAYOUT_PART;
const SWEEP = "tests/ui/layout/no-overflow.test.ts";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["tests/stores.ts", "tests/setup.ts"],
    // Node environment by default; jsdom for tests/ui/** except its layout
    // suite, which needs a real browser (ADR-093 rests-on row 1) and so gets
    // its own node-environment project with `browser.ts` as global setup.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          exclude: ["tests/ui/**", "node_modules/**", ".wt/**", ...LIVE_SCHEMA_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          environment: "jsdom",
          include: ["tests/ui/**/*.test.{ts,tsx}"],
          exclude: ["tests/ui/layout/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "layout",
          environment: "node",
          include: [LAYOUT_PART?.includes("/") ? SWEEP : "tests/ui/layout/**/*.test.ts"],
          exclude: LAYOUT_PART === "rest" ? [SWEEP] : [],
          // A concurrent case holds a Chromium of its own; a CI runner has four cores.
          maxConcurrency: 4,
          globalSetup: ["tests/ui/layout/browser.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          environment: "node",
          include: LIVE_SCHEMA_TESTS,
          fileParallelism: false,
          // Every query is a process of its own, so a slow runner stretches a sound case past the default 5 s.
          testTimeout: 30_000,
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
