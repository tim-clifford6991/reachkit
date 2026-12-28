// SPEC §5 — the one record a customer adds, as every mail that carries it draws it: headed by the company it is added
// at, in that company's field labels, with Cloudflare's one instruction beside it.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { GuideView } from "@/lib/publish/destinations/hosted/dns-guide";
import type { MailBlock } from "../blocks/types";

const PROXY = "setup.destination.dnsProxy" satisfies CopyKey;

export function recordBlocks(view: GuideView): MailBlock[] {
  return [
    { block: "heading", level: 2, text: view.title.key, vars: view.title.vars },
    { block: "facts", items: view.rows.map((row) => ({ label: row.label, value: "word" in row ? copy(row.word) : row.text })) },
    ...(view.proxy ? [{ block: "paragraph", text: PROXY, tone: "quiet" } as const] : []),
  ];
}
