// The record block's and the check's sentences, read on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import { DNS_GUIDES, type GuideKey } from "@/lib/publish/destinations/hosted/dns-guide";

/** Every word a guide, and the line over it, can draw, read off the guides themselves. */
const GUIDE_KEYS: readonly GuideKey[] = [
  ...new Set(Object.values(DNS_GUIDES).flatMap((guide) => [...guide.steps, ...guide.fields.flatMap(({ label, value }) => ("word" in value ? [label, value.word] : [label]))])),
  "setup.destination.dnsAt", "setup.destination.dnsNameserver", "setup.destination.dnsWhere",
];

const COPY_VALUE_KEYS = ["setup.destination.guide.copied", "setup.destination.guide.copy", "setup.connect.copied.sr"] as const;
export const copyValueWords = () => wordsOf(COPY_VALUE_KEYS);
export type CopyValueWords = ReturnType<typeof copyValueWords>;

/** The record, its send and the check, on every screen that draws them; Setup's own check keys included. */
export const DESTINATION_KEYS = [
  ...GUIDE_KEYS,
  ...COPY_VALUE_KEYS,
  "settings.destination.hostname.live", "settings.destination.hostname.waiting", "setup.destination.guide.full-name", "setup.destination.dnsProxy",
  "setup.destination.guide.open", "setup.connect.send.label", "setup.connect.send.action", "setup.connect.send.sent", "setup.connect.send.invalid",
  "setup.connect.send.limited", "setup.connect.send.failed",
  "settings.destination.check.button", "settings.destination.check.live", "settings.destination.check.wait",
  "settings.destination.check.could-not-ask", "settings.destination.check.not-configured", "settings.destination.check.not-configured.unconfirmed",
  "setup.destination.label.refused.invalid", "setup.destination.label.refused.taken", "setup.destination.check.address-unsaved",
  "settings.destination.check.dns.points-here", "settings.destination.check.dns.points-elsewhere", "settings.destination.check.dns.not-yet",
  "settings.destination.check.dns.unknown", "settings.destination.check.too-soon", "settings.destination.check.dns.proxied",
  "settings.destination.check.refused.challenge", "settings.destination.check.refused.in-use", "chrome.footer.contact.address",
  "setup.connect.check", "setup.connect.connected",
] as const;
export type DestinationWords = Words<(typeof DESTINATION_KEYS)[number]>;
