// SPEC §0 "Knowledge base" — the opening hours a business's own structured data gives. Pure and free. Wrong hours are
// worse than none, so a business's hours are read whole or left out: one value not understood leaves out all of them.
import type { HTMLElement } from "node-html-parser";
import { identityOf } from "@/lib/business/identity";
import { PROFILE_PROMPT_CAPS } from "@/lib/config/constants";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { derivePurpose } from "../purpose";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TIME = "(?:[01]?\\d|2[0-3]):[0-5]\\d|24:00";
const TIME_RE = new RegExp(`^(${TIME})(?::[0-5]\\d)?$`);
const DAY = "(?:Mo|Tu|We|Th|Fr|Sa|Su)", SPAN = `(?:${TIME})-(?:${TIME})`;
/** One group of the documented form, "Mo,Tu 09:00-12:00" or "Mo-Fr 09:00-12:00,13:00-17:00", and a whole value of them. */
const GROUP = `(${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)*) (${SPAN}(?:,${SPAN})*)`;
const GROUP_RE = new RegExp(GROUP, "g");
const WHOLE_RE = new RegExp(`^${GROUP}(?:[,; ]${GROUP})*$`);

type Node = Record<string, unknown>;
const nodeOf = (value: unknown): Node | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Node) : null);
const listOf = (value: unknown): unknown[] => (value === undefined || value === null ? [] : [value].flat());
const textOf = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Each day's spans, by the day's place in the week. */
type Week = Map<number, Set<string>>;

function open(week: Week, day: number, opens: string, closes: string): void {
  // The documented way to say a day is closed.
  if (opens === closes) return;
  const said = /^0?0:00$/.test(opens) && /^(?:23:59|24:00)$/.test(closes) ? "open 24 hours" : `${opens}–${closes}`;
  week.set(day, (week.get(day) ?? new Set()).add(said));
}

/** Adds an `openingHours` value; false where any of it is not understood. */
function addShorthand(week: Week, value: unknown): boolean {
  const text = textOf(value).replace(/[–—]/g, "-").replace(/\s*([-,;])\s*/g, "$1");
  if (!WHOLE_RE.test(text)) return false;
  const at = (day: string): number => DAYS.findIndex((name) => name.startsWith(day));
  for (const [, days, spans] of text.matchAll(GROUP_RE)) {
    for (const part of days!.split(",")) {
      const [from, to = from] = part.split("-").map(at) as [number, number?];
      for (let day = from; ; day = (day + 1) % 7) {
        for (const span of spans!.split(",")) open(week, day, ...(span.split("-") as [string, string]));
        if (day === to) break;
      }
    }
  }
  return true;
}

/** Adds an `OpeningHoursSpecification`; false where any of it is not understood. A dated one is a holiday's, and is passed over. */
function addSpecified(week: Week, value: unknown): boolean {
  const spec = nodeOf(value);
  if (spec === null) return false;
  if (spec.validFrom !== undefined || spec.validThrough !== undefined) return true;
  const opens = TIME_RE.exec(textOf(spec.opens))?.[1], closes = TIME_RE.exec(textOf(spec.closes))?.[1];
  const days = listOf(spec.dayOfWeek).map((day) => DAYS.indexOf(textOf(day).replace(/^https?:\/\/schema\.org\//, "")));
  if (opens === undefined || closes === undefined || days.length === 0 || days.includes(-1)) return false;
  for (const day of days) open(week, day, opens, closes);
  return true;
}

/** A week as it is said: a line for each set of hours, with its days. */
function saidWeek(week: Week): string[] {
  const rows = new Map<string, string[]>();
  for (const [day, spans] of [...week].sort(([a], [b]) => a - b)) {
    const said = [...spans].join(", ");
    rows.set(said, [...(rows.get(said) ?? []), DAYS[day]!]);
  }
  return [...rows].map(([said, days]) => `${days.join(", ")} ${said}`);
}

/** The lines of hours given as spans, a day being its place in the week from Monday. */
export function hoursOfSpans(spans: readonly { day: number; opens: string; closes: string }[]): string[] {
  const week: Week = new Map();
  for (const span of spans) open(week, span.day, span.opens, span.closes);
  return saidWeek(week);
}

/** One business's hours as one line under its name and town, days of the same hours together; null where they are not read whole. */
function lineOf(node: Node): { label: string; line: string } | null {
  const week: Week = new Map();
  const specified = listOf(node.openingHoursSpecification);
  const whole = specified.length > 0 ? specified.every((spec) => addSpecified(week, spec)) : listOf(node.openingHours).every((hours) => addShorthand(week, hours));
  if (!whole || week.size === 0) return null;
  const label = [textOf(node.name), textOf(nodeOf(node.address)?.addressLocality)].filter((part) => part !== "").join(", ");
  const line = `${label === "" ? "" : `${label}: `}${saidWeek(week).join("; ")}`;
  // A longer line would be cut in the prompt, and lose its last days.
  return line.length > PROFILE_PROMPT_CAPS.knowledgeItemChars ? null : { label, line };
}

/** Whether a node is the business whose site this is: a business by type, and none that names another site. */
function isOwn(node: Node, url: string): boolean {
  const types = listOf(node["@type"]).filter((type): type is string => typeof type === "string");
  const kind = identityOf(types)?.kind;
  if (kind !== "local_business" && kind !== "organization") return false;
  const site = registrableDomain(new URL(url).hostname);
  return [node.url, node["@id"]].flatMap(listOf).every((address) => {
    try {
      return registrableDomain(new URL(textOf(address), url).hostname) === site;
    } catch {
      return false;
    }
  });
}

/**
 * The hours the site's home, about or contact page gives for the business itself. Only a node at the top of its schema
 * is read, never one inside a review, a mention or an event, and only a script in the page's head or straight under its
 * body, which no example or template holds.
 */
export function hoursInMarkup(root: HTMLElement, url: string): string[] {
  const purpose = derivePurpose({ url, title: "", h1: "" });
  if (new URL(url).pathname !== "/" && purpose !== "about" && purpose !== "contact") return [];
  const own: Node[] = [];
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    if (!["head", "body"].includes(script.parentNode?.rawTagName?.toLowerCase() ?? "")) continue;
    try {
      const top = [JSON.parse(script.rawText) as unknown].flat().flatMap((value) => [value, ...listOf(nodeOf(value)?.["@graph"])]);
      own.push(...top.map(nodeOf).filter((node): node is Node => node !== null && isOwn(node, url)));
    } catch {
      // A schema that is not JSON says nothing.
    }
  }
  const lines = [...new Map(own.map(lineOf).filter((read) => read !== null).map((read) => [read.line, read])).values()];
  // Entries no name tells apart may contradict each other: then none is certain.
  const labels = new Set(lines.map(({ label }) => label));
  return labels.size < lines.length || (lines.length > 1 && labels.has("")) ? [] : lines.map(({ line }) => line);
}
