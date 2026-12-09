// The label every piece of model text is drawn with (REQ-093 criterion 2), apart from `./text.ts` because it reads the registry.
import { copy } from "@/lib/presentation/copy";
import type { GeneratedText } from "./text.ts";

/** REQ-093 criterion 2. A written page carries its id and title, and the rest
 *  where the surface holds them; a proposed page carries a title and a slug
 *  and has no description arm at all — the requirement admits none. */
export type PageIdentity =
  | {
      state: "written";
      pageId: string;
      title: GeneratedText;
      slug?: GeneratedText;
      body?: GeneratedText;
      description?: GeneratedText;
      /** The customer has saved an edit, so the label credits them. */
      edited?: boolean;
    }
  | {
      state: "proposed";
      opportunityId: string;
      title: GeneratedText;
      slug: GeneratedText;
      /** The report's free page, which a lead gets written on asking. */
      offered?: boolean;
    };

/** One label producer (rule 7.1): both `renderGenerated` and
 *  `generatedLabel` delegate here, so there is exactly one place that
 *  chooses between the `generated.page.*` keys. */
function labelFor(pageTitle: string, written: boolean, edited = false, offered = false): string {
  if (edited) return copy("generated.page.edited");
  if (written) return copy("generated.page.written", { pageTitle });
  return copy(offered ? "generated.page.offered" : "generated.page.proposed", { pageTitle });
}

/** The one sink for model text. It cannot be called without the identity of
 *  the page the text belongs to, and it returns the label and the text as
 *  one value, so a caller cannot render the text and drop the label.
 *  `text` is returned untruncated — the decision to truncate belongs to
 *  the surface (BP-020 `## Error & edge behavior`, tenth bullet). */
export function renderGenerated(
  field: GeneratedText,
  page: PageIdentity
): { label: string; text: string; proposed: boolean } {
  const proposed = page.state === "proposed";
  return { label: labelFor(page.title.text, !proposed, page.state === "written" && page.edited === true, page.state === "proposed" && page.offered === true), text: field.text, proposed };
}

/** BP-019's declared helper, unchanged: the label alone, for a caller that
 *  already holds a `renderGenerated` result and needs its label
 *  separately. */
export function generatedLabel(a: { pageTitle: string; written: boolean }): { label: string } {
  return { label: labelFor(a.pageTitle, a.written) };
}
