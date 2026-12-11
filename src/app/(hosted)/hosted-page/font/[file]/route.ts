// The faces `/style.css` names, on the customer's own host. Every file is written during
// `next build`; any other name answers 404.
import { readFile } from "node:fs/promises";
import { cacheLife } from "next/cache";
import { hostedFontFaces } from "../faces";

export async function generateStaticParams(): Promise<{ file: string }[]> {
  const { files } = await hostedFontFaces();
  return [...files.keys()].map((file) => ({ file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const bytes = await face((await params).file);
  if (bytes === null) return new Response(null, { status: 404 });
  return new Response(bytes, { headers: { "Content-Type": "font/woff2" } });
}

/** Read once and kept: the faces change only with a deploy. */
async function face(file: string): Promise<Uint8Array<ArrayBuffer> | null> {
  "use cache";
  cacheLife("max");
  const source = (await hostedFontFaces()).files.get(file);
  return source === undefined ? null : new Uint8Array(await readFile(source));
}
