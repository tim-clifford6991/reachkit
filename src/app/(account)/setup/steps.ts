// docs/SPEC.md §5 — setup's two steps in order: Site at `/setup`, Connect at `/setup/connect`.
export const SETUP_STEPS = ["site", "publishing"] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number];
