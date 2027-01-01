// The label every piece of model text is drawn with, apart from `./text.ts` because it reads the registry.
import { copy } from "@/lib/presentation/copy";
import type { GeneratedText } from "./text.ts";

/** The label alone, for a surface that draws the text itself. `edited`: the customer has saved an edit, so it credits them. */
export function generatedLabel(page: { written: boolean; edited?: boolean }): string {
  return copy(page.edited === true ? "generated.page.edited" : page.written ? "generated.page.written" : "generated.page.proposed");
}

/** The one sink for model text: the label and the text come back as one value, so a caller cannot draw the text and drop the
 * label. `text` is untruncated; shortening it is the surface's. */
export function renderGenerated(field: GeneratedText, page: { written: boolean; edited?: boolean }): { label: string; text: string } {
  return { label: generatedLabel(page), text: field.text };
}
