/** A stored logo as its own answer: whatever the file holds, it is a picture that runs nothing. */
export function logoResponse(logo: { bytes: Buffer; type: string }, headers: Record<string, string> = {}): Response {
  return new Response(new Uint8Array(logo.bytes), {
    status: 200,
    headers: {
      "Content-Type": logo.type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      ...headers,
    },
  });
}
