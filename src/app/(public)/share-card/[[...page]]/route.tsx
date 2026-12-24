// The share picture of every public page, drawn once at the build: the home's at `/share-card`, a page's under it.
import { HeadlineCard, drawn } from "../../_seo/og-card";
import { SUBJECT_PATHS, headlineAt } from "../../_seo/share-card";

export const dynamic = "force-static";
/** Only a page of ours has a picture, so no address can put words on the card. */
export const dynamicParams = false;

export function generateStaticParams(): { page: string[] }[] {
  return ["/", ...SUBJECT_PATHS].map((path) => ({ page: path.split("/").filter(Boolean) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ page?: string[] }> }): Promise<Response> {
  const { page = [] } = await params;
  return drawn(<HeadlineCard headline={headlineAt(`/${page.join("/")}`)} home={page.length === 0} />);
}
