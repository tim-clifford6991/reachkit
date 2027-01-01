// BUILD §4.7, §9 — the archive's shape, as a value a test can assert
// against without unzipping anything.
//
// One entry per page ReachKit wrote, in `created_at` order, so two runs produce an identical
// manifest and an identical archive. Every field is present on every page: `publishedAt`, `liveUrl`
// and `unpublishedAt` are **explicit nulls** where they do not apply and never absent keys, so a
// reader can tell "this page was never published" from "we forgot to write this down".
//
// This module reads and writes nothing. Building the archive is
// `archive.ts`'s; what a page's file says is `frontmatter.ts`'s.
import { isWritten, pageStateOf, type PageState } from "./pages";
import { slugsFor } from "./slug";
import type { ExportPageRow, ExportPublicationRow } from "./store";
import type { State } from "@/lib/publish/types";

export interface ExportManifestPage {
  /** `pages/<slug>.md`, collision-suffixed, never a title. */
  readonly path: string;
  readonly title: string;
  readonly state: PageState;
  readonly publishedAt: Date | null;
  readonly liveUrl: string | null;
  readonly unpublishedAt: Date | null;
}

export interface ExportManifest {
  /** Each page with the body it was written with, in one order. */
  readonly pages: readonly (ExportManifestPage & { readonly body: string })[];
}

/** The publication a page's dates come from. A page can carry more than one
 *  row over its life (§9's retries write one per attempt); the one that
 *  matters is the one that went live, and where none did, the latest. */
function publicationFor(
  rows: readonly ExportPublicationRow[]
): ExportPublicationRow | null {
  const published = rows.filter((row) => row.published_at !== null);
  if (published.length === 0) return rows[0] ?? null;
  return published.reduce((latest, row) =>
    (row.published_at ?? "") > (latest.published_at ?? "") ? row : latest
  );
}

export function buildManifest(pages: readonly ExportPageRow[], publications: readonly ExportPublicationRow[]): ExportManifest {
  const written = pages.filter((page) => isWritten(page.body_md));
  const slugs = slugsFor(written.map((page) => page.title));

  const byDraft = new Map<string, ExportPublicationRow[]>();
  for (const row of publications) {
    const rows = byDraft.get(row.draft_id);
    if (rows === undefined) byDraft.set(row.draft_id, [row]);
    else rows.push(row);
  }

  return {
    pages: written.map((page, index) => {
      const slug = slugs[index] as string;
      const publication = publicationFor(byDraft.get(page.id) ?? []);
      return {
        path: `pages/${slug}.md`,
        body: page.body_md ?? "",
        title: page.title,
        state: pageStateOf(page.state as State),
        publishedAt:
          publication?.published_at == null ? null : new Date(publication.published_at),
        liveUrl: publication?.live_url ?? null,
        unpublishedAt:
          publication?.unpublished_at == null ? null : new Date(publication.unpublished_at),
      };
    }),
  };
}
