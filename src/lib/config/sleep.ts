/** Waits `ms`. The global timer, not `node:timers/promises`: the browser calls this too, and a stubbed clock reaches it. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
