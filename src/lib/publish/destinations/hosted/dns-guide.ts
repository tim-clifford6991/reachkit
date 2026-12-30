// SPEC §5 — the steps a founder follows to add their CNAME, chosen by the nameserver lookup. Eight providers have their
// own steps, fields in their dashboard's labels and a link where stable; everyone else gets the generic steps.
// Data only, every word a registry key; the client record block imports it, so nothing here reaches a server module.
import type { CopyKey } from "@/lib/presentation/copy";
import type { DnsGuideId, DnsWhere } from "./dns-provider";
/** Every word a guide draws, so a screen can be handed them as one closed set. */
export type GuideKey = Extract<CopyKey, `setup.destination.${string}` | `setup.connect.record.title${string}` | "setup.connect.steps.check">;

/** Which of the record's values a field is filled with, or a fixed word
 *  from the provider's own dashboard. */
export type GuideValue = { from: "name" | "type" | "target" } | { word: GuideKey };

export interface DnsGuide {
  /** Numbered steps, in order. Each may use `{zone}`, `{name}`, `{host}`. */
  steps: readonly GuideKey[];
  /** The record as the provider's form asks for it, top to bottom. */
  fields: readonly { label: GuideKey; value: GuideValue }[];
  /** The provider's page for `zone`, or its list of domains; `null` with no address its own site answers. */
  link: ((zone: string) => string) | null;
  /** The provider reads a target with no closing dot as a name inside the customer's own domain. */
  dotted?: true;
  /** Cloudflare's one proxy instruction is drawn beside the steps. */
  proxy: boolean;
}

const NAME = { from: "name" } as const;
const TYPE = { from: "type" } as const;
const TARGET = { from: "target" } as const;

export const DNS_GUIDES: Readonly<Record<DnsGuideId, DnsGuide>> = {
  cloudflare: {
    steps: [
      "setup.destination.guide.cloudflare.1",
      "setup.destination.guide.cloudflare.2",
      "setup.destination.guide.cloudflare.3",
      "setup.destination.guide.cloudflare.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.name", value: NAME },
      { label: "setup.destination.guide.field.target", value: TARGET },
      { label: "setup.destination.guide.field.proxy-status", value: { word: "setup.destination.guide.value.dns-only" } },
      { label: "setup.destination.guide.field.ttl", value: { word: "setup.destination.guide.value.auto" } },
    ],
    // Cloudflare's own account-agnostic deep link: the dashboard asks which
    // account and zone, then opens the records page.
    link: () => "https://dash.cloudflare.com/?to=/:account/:zone/dns/records",
    proxy: true,
  },
  godaddy: {
    steps: [
      "setup.destination.guide.godaddy.1",
      "setup.destination.guide.godaddy.2",
      "setup.destination.guide.godaddy.3",
      "setup.destination.guide.godaddy.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.name", value: NAME },
      { label: "setup.destination.guide.field.value", value: TARGET },
    ],
    link: (zone) => `https://dcc.godaddy.com/manage/${encodeURIComponent(zone)}/dns`,
    proxy: false,
  },
  namecheap: {
    steps: [
      "setup.destination.guide.namecheap.1",
      "setup.destination.guide.namecheap.2",
      "setup.destination.guide.namecheap.3",
      "setup.destination.guide.namecheap.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.host", value: NAME },
      { label: "setup.destination.guide.field.value", value: TARGET },
      { label: "setup.destination.guide.field.ttl", value: { word: "setup.destination.guide.value.automatic" } },
    ],
    link: (zone) => `https://ap.www.namecheap.com/Domains/DomainControlPanel/${encodeURIComponent(zone)}/advancedns`,
    proxy: false,
  },
  squarespace: {
    steps: [
      "setup.destination.guide.squarespace.1",
      "setup.destination.guide.squarespace.2",
      "setup.destination.guide.squarespace.3",
      "setup.destination.guide.squarespace.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.name", value: NAME },
      { label: "setup.destination.guide.field.data", value: TARGET },
    ],
    link: () => "https://account.squarespace.com/domains",
    proxy: false,
  },
  route53: {
    steps: [
      "setup.destination.guide.route53.1",
      "setup.destination.guide.route53.2",
      "setup.destination.guide.route53.3",
      "setup.destination.guide.route53.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.record-name", value: NAME },
      { label: "setup.destination.guide.field.record-type", value: TYPE },
      { label: "setup.destination.guide.field.value", value: TARGET },
      { label: "setup.destination.guide.field.routing-policy", value: { word: "setup.destination.guide.value.simple-routing" } },
    ],
    // The zone's id is not ours to know: the hosted zones list.
    link: () => "https://console.aws.amazon.com/route53/v2/hostedzones",
    proxy: false,
  },
  vercel: {
    steps: [
      "setup.destination.guide.vercel.1",
      "setup.destination.guide.vercel.2",
      "setup.destination.guide.vercel.3",
    ],
    fields: [
      { label: "setup.destination.guide.field.name", value: NAME },
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.value", value: TARGET },
    ],
    link: () => "https://vercel.com/dashboard/domains",
    proxy: false,
  },
  strato: {
    steps: [
      "setup.destination.guide.strato.1",
      "setup.destination.guide.strato.2",
      "setup.destination.guide.strato.3",
      "setup.destination.guide.strato.4",
      "setup.destination.guide.strato.5",
    ],
    fields: [
      { label: "setup.destination.guide.field.prefix-de", value: NAME },
      { label: "setup.destination.guide.field.type-de", value: TYPE },
      { label: "setup.destination.guide.field.value-de", value: TARGET },
    ],
    link: null,
    dotted: true,
    proxy: false,
  },
  ionos: {
    steps: [
      "setup.destination.guide.ionos.1",
      "setup.destination.guide.ionos.2",
      "setup.destination.guide.ionos.3",
      "setup.destination.guide.ionos.4",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.host-name", value: NAME },
      { label: "setup.destination.guide.field.points-to", value: TARGET },
    ],
    // Each country has its own sign-in, and which one is theirs is not known.
    link: null,
    proxy: false,
  },
  generic: {
    steps: [
      "setup.destination.guide.generic.1",
      "setup.destination.guide.generic.2",
      "setup.destination.guide.generic.3",
    ],
    fields: [
      { label: "setup.destination.guide.field.type", value: TYPE },
      { label: "setup.destination.guide.field.generic-name", value: NAME },
      { label: "setup.destination.guide.field.generic-target", value: TARGET },
    ],
    link: null,
    proxy: false,
  },
};

/** The provider's name field: the host less its zone (`content.acme.com` in `acme.com` → `content`), else whole. */
export function nameInZone(host: string, zone: string): string {
  const h = host.toLowerCase();
  const z = zone.toLowerCase();
  return h.endsWith(`.${z}`) ? h.slice(0, -(z.length + 1)) : h;
}

/** One row of the record as the provider's form asks for it: its label, and a value or a fixed word. */
export type GuideRow = { label: GuideKey; from: "name" | "type" | "target"; text: string } | { label: GuideKey; word: GuideKey };

/** What the record block and the web person's mail both draw, so the two cannot differ. */
export interface GuideView {
  id: DnsGuideId;
  /** The heading over the record: the company, or the domain where the company is not known. */
  title: { key: GuideKey; vars: Record<string, string> };
  /** Said above the steps where the record is already there, as they add one; `null` where it is still to add. */
  edit: { key: GuideKey; vars: Record<string, string> } | null;
  steps: readonly { key: GuideKey; vars: Record<string, string> }[];
  rows: readonly GuideRow[];
  proxy: boolean;
  link: string | null;
}

export function guideView(a: { record: { type: string; name: string; value: string }; where: DnsWhere; zone: string; added?: boolean }): GuideView {
  const added = a.added === true;
  const id = a.where.kind === "provider" ? a.where.guide : "generic";
  const guide = DNS_GUIDES[id];
  const slots = { zone: a.zone, name: nameInZone(a.record.name, a.zone), host: a.record.name };
  const texts = { name: slots.name, type: a.record.type, target: guide.dotted === true ? `${a.record.value}.` : a.record.value };
  return {
    id,
    title:
      a.where.kind === "provider"
        ? { key: added ? "setup.connect.record.title.check" : "setup.connect.record.title", vars: { provider: a.where.provider } }
        : { key: added ? "setup.connect.record.title.check.unknown" : "setup.connect.record.title.unknown", vars: { domain: a.zone } },
    edit: added ? { key: "setup.connect.steps.check", vars: { name: slots.name } } : null,
    steps: guide.steps.map((key) => ({ key, vars: slots })),
    rows: guide.fields.map(({ label, value }) =>
      "word" in value ? { label, word: value.word } : { label, from: value.from, text: texts[value.from] },
    ),
    proxy: guide.proxy,
    link: guide.link === null || a.where.kind !== "provider" ? null : guide.link(a.zone),
  };
}
