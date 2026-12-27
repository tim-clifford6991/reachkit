// How often each free tool answers: the tool and the day, and nothing else about the check.
import { after } from "next/server";
import { isbot } from "isbot";
import type { ToolTag } from "@/lib/analytics/ref";
import { now } from "@/lib/config/now";
import { failureCode, writeOpsEvents } from "@/lib/ops/events";

/** Written once the answer is sent, so no visitor waits on it; a write that fails is a use not counted. */
export function countUse(tool: ToolTag, requestHeaders: Pick<Headers, "get">): void {
  if (isbot(requestHeaders.get("user-agent"))) return;
  const day = now().toISOString().slice(0, 10);
  after(() =>
    writeOpsEvents("tool_used", { code: day, read: tool, at: `${day}T00:00:00Z` }).catch((error: unknown) =>
      console.warn(JSON.stringify({ event: "tool_use_uncounted", tool, reason: failureCode(error) }))
    )
  );
}
