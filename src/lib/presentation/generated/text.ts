// BUILD §2.5 — model output, wrapped where it is read out of storage. It reaches a screen through `renderGenerated` or
// `renderQuestion`; the label is `./label.ts`'s, so a browser that reads stored model text does not also load the registry.

export interface GeneratedText {
  readonly source: "model";
  readonly text: string;
}

export function fromStored(value: string): GeneratedText {
  return Object.freeze({ source: "model", text: value });
}
