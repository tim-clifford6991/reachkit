// The outreach channel or free tool a free scan came from. Server code only: an
// allow-list, so no name, address or free text ever reaches `scans.ref`.

/** Each free tool by its address under `/tools/`, and the tag its closing and its count carry; `scans.ref` holds 1 to 16 lowercase letters and nothing else. */
export const TOOL_TAGS = { "on-page-check": "onpagecheck", "meta-preview": "metapreview", "website-not-showing-on-google": "notongoogle", "can-chatgpt-read-my-website": "chatgptreads", "faq-generator": "faqgenerator", "what-chatgpt-says-about-my-business": "chatgptsays" } as const;

export type ToolSlug = keyof typeof TOOL_TAGS;
export type ToolTag = (typeof TOOL_TAGS)[ToolSlug];

export const REF_TAGS = [
  "linkedin",
  "x",
  "email",
  "reddit",
  "indiehackers",
  "producthunt",
  "community",
  "network",
  "event",
  "video",
  "whatsapp",
  "referral",
  "coldemail",
  "directory",
  ...Object.values(TOOL_TAGS),
] as const;

export type RefTag = (typeof REF_TAGS)[number];

/** The tag when `value` is one on the list once trimmed and lowercased; anything else is `null`. */
export function refOf(value: unknown): RefTag | null {
  if (typeof value !== "string") return null;
  const tag = value.trim().toLowerCase();
  return (REF_TAGS as readonly string[]).includes(tag) ? (tag as RefTag) : null;
}
