// The characters of a fetched body, read in the encoding it was written in.

/** Where a document names its own encoding: its first bytes, as a `<meta>` tag or an XML declaration. */
const DECLARED_RE = /<(?:meta|\?xml)\b[^<>]{0,300}?\b(?:charset|encoding)\s{0,9}=\s{0,9}["']?\s{0,9}([\w.:-]{1,40})/i;
const HEAD_BYTES = 4096;

/** `body` as text. Bytes that are valid UTF-8 are UTF-8 whatever is declared, since a server's default header
 *  often names another encoding; the rest are read in the encoding the header names, then the one the document
 *  names, then UTF-8. */
export function decodeBody(body: Buffer, contentType: string | undefined): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    // Not UTF-8: what the page declares decides.
  }
  const inHeader = /charset\s{0,9}=\s{0,9}["']?([\w.:-]{1,40})/i.exec(contentType ?? "")?.[1];
  const inDocument = DECLARED_RE.exec(body.toString("latin1", 0, HEAD_BYTES))?.[1];
  for (const label of [inHeader, inDocument]) {
    if (label === undefined) continue;
    try {
      return new TextDecoder(label).decode(body);
    } catch {
      // A name no decoder knows: the next one is asked.
    }
  }
  return body.toString("utf8");
}
