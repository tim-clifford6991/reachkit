// Follow-up 3 of a lead's three notes: a state of the `nurture` kind, filed in `variants/`.
import { previewNurture } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewNurture(3);

export default async function NurtureFollowUp3Mail() {
  return (await compose()).document;
}
