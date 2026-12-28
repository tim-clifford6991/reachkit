// The owner's daily digest on a quiet day.
import { previewDigest } from "../_digest";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewDigest("quiet");

export default async function OwnerDigestQuiet() {
  return (await compose()).document;
}
