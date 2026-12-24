// How a name and a domain spell one thing. No imports: browser code reads it.

/** A text as its letters and digits alone, accents dropped ("café" → "cafe"). */
export function letters(text: string): string {
  return (text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").match(/[\p{L}\p{N}]+/gu) ?? []).join("");
}

/** Every way a domain may spell a text: accents dropped, and the German way ("bäckerei" → "baeckerei"). */
export function spellings(text: string): readonly string[] {
  const german = text.normalize("NFC").replace(/[äöü]/giu, (vowel) => `${vowel.normalize("NFKD")[0]}e`);
  return [...new Set([letters(text), letters(german)])].filter((spelling) => spelling !== "");
}

/** Whether two texts spell one name: "Müller", "Muller" and "mueller" as "müller" do. */
export function spelledAlike(a: string, b: string): boolean {
  const other = spellings(b);
  return spellings(a).some((spelling) => other.includes(spelling));
}
