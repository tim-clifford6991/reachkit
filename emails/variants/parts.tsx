// The parts no product mail uses yet, for the designer's read: offer band, pill, chips, row pills, page frame, price block.
import { composeParts } from "../_parts";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = composeParts;

export default async function PartsMail() {
  return (await compose()).document;
}
