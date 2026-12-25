// BUILD §2.5 — model output, branded at the point it is read out of storage.
//
// Model output, wrapped at the point it is read out of storage. `fromStored` is this module's only
// exported constructor of `GeneratedText`, no overload accepts a literal, and no widening cast
// appears in this file — that closes a cast-based or second-constructor mint *inside this module*.
// `GeneratedText` is a plain, unbranded interface (the declared
// shape), so TypeScript's structural typing accepts a hand-written object literal shaped `{ source:
// 'model', text: <any string> }`, written in *any* file — including a real surface — wherever a
// `GeneratedText` is expected, with no cast and no second constructor at all. This module does not
// close that path. `GeneratedText` is the declared interface, so the gap stands;
// `tests/presentation/generated/text.test.ts` reproduces the exact construction.
//
// `renderGenerated` is the one sink for model text: it cannot be called without the identity of the
// page the text belongs to, and it returns the label and the text as one value, so a caller cannot
// render the text and drop the label. This file imports nothing under `src/lib/llm/` — nothing here
// ever reaches for a model at render time; `renderGenerated` renders whatever `fromStored` read
// from storage, untouched. The label is `./label.ts`'s, so a browser that reads stored model text
// does not also load the registry.

/** The seven stored columns a language model can produce.
 * `tests/presentation/generated/flow-gate.test.ts` gates every value read from one of these
 * against reaching a surface any other way than through `renderGenerated` or `renderQuestion`. */
export type GeneratedColumn =
  | "drafts.body"
  | "drafts.title"
  | "drafts.slug"
  | "drafts.description"
  | "opportunities.proposed_title"
  | "opportunities.proposed_slug"
  | "questions.wording";

/** Model output, wrapped at the point it is read out of storage. */
export interface GeneratedText {
  readonly source: "model";
  readonly text: string;
}

/** This module's only exported constructor of a `GeneratedText`. No overload accepts a literal and
 * no widening cast appears in this file — that closes a cast-based or second-constructor mint
 * inside this module. It does not, and structurally cannot, prevent a differently-typed object
 * literal built outside this module and passed in anywhere a `GeneratedText` is expected (see the
 * module header comment above). */
export function fromStored(column: GeneratedColumn, value: string): GeneratedText {
  return Object.freeze({ source: "model", text: value });
}
