// SPEC §7 — the sections several types share.
import type { SectionFacts, TemplateSection } from "./types";

/** The answer by the reader's own case, where a price's worked sum stands. */
export const CASES: TemplateSection = { key: "cases" };

/** Further questions buyers were seen to ask. */
export const asked = (): TemplateSection => ({ key: "asked", repeat: { min: 0, max: 3 } });

/** The page's one section on this business. */
export const business = (onlyWith?: SectionFacts): TemplateSection => ({ key: "business", ...(onlyWith === undefined ? {} : { onlyWith: { facts: onlyWith, min: 1 } }) });
