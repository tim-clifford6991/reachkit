import type { RefTag } from "@/lib/analytics/ref";

/** The channel tags of a link one person sends another. */
export const CHANNELS = ["coldemail", "linkedin", "x", "whatsapp", "network", "event"] as const satisfies readonly RefTag[];
export type Channel = (typeof CHANNELS)[number];

export const isChannel = (value: unknown): value is Channel => (CHANNELS as readonly unknown[]).includes(value);
