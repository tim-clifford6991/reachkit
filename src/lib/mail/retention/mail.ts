// SPEC §8, Retention — the shape the retention templates return and their shared absolute link; a leaf the templates import.
import { env } from "@/lib/config/env";
import type { CopyKey } from "@/lib/presentation/copy";
import type { MailBlock } from "../blocks/types";
import type { OptOutControl } from "../shell/compose";

/** A retention template's subject, preheader and blocks, with the win-back's footer reason and opt-out. */
export interface RetentionMail {
  readonly subject: CopyKey;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
  readonly reason?: CopyKey;
  readonly reasonVars?: Readonly<Record<string, string | number>>;
  /** Present on the kinds the address-wide opt-out stops. */
  readonly optOut?: OptOutControl;
}

/** Absolute, because a mail client resolves no relative path. */
export function appHref(path: string): string {
  return new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
}
