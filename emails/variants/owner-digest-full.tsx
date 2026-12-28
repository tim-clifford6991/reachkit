// The owner's daily digest on a full day, with one figure that could not be read and the week's section.
import { previewDigest } from "../_digest";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewDigest("full");

export default async function OwnerDigestFull() {
  return (await compose()).document;
}
