// tests/account/export/manifest.test.ts — REQ-078 c1, c4
//
// The manifest half of criterion 4: the four fields exist per page and the
// nulls are explicit. Writing them into each file's front matter is
// `frontmatter.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb } from "../../publish/harness";

applyEnvFixture();

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { buildManifest } = await import("@/lib/account/export/manifest");
const { supabaseExportStore } = await import("@/lib/account/export/store");
const { slugsFor } = await import("@/lib/account/export/slug");
const { newMemoryExport, page, publication } = await import("./memory-store");

let state = newMemoryExport();

beforeEach(() => {
  state = newMemoryExport();
});

const manifest = () => buildManifest(state.pages, state.publications);

describe("REQ-078 c1 — every state appears", () => {
  it("published, in review, vetoed and failed all carry an entry", async () => {
    state.pages.push(
      page({ id: "a", title: "Live", state: "published", created_at: "2026-09-01T00:00:00.000Z" }),
      page({ id: "b", title: "Waiting", state: "in_review", created_at: "2026-09-02T00:00:00.000Z" }),
      page({ id: "c", title: "Vetoed", state: "skipped", created_at: "2026-09-03T00:00:00.000Z" }),
      page({ id: "d", title: "Failed", state: "needs_attention", created_at: "2026-09-04T00:00:00.000Z" })
    );
    expect(manifest().pages.map((p) => p.state)).toEqual([
      "published",
      "in_review",
      "vetoed",
      "failed",
    ]);
  });
});

describe("REQ-078 c4 — the four fields, and the nulls are explicit", () => {
  it("a published page carries publishedAt and liveUrl", async () => {
    state.pages.push(page({ id: "a", title: "Live", state: "published" }));
    state.publications.push(
      publication({
        draft_id: "a",
        live_url: "https://content.example.com/live",
        published_at: "2026-09-02T09:00:00.000Z",
      })
    );
    const [entry] = manifest().pages;
    expect(entry?.publishedAt).toEqual(new Date("2026-09-02T09:00:00.000Z"));
    expect(entry?.liveUrl).toBe("https://content.example.com/live");
    expect(entry?.unpublishedAt).toBeNull();
  });

  it("a page that is no longer published carries unpublishedAt", async () => {
    state.pages.push(page({ id: "a", title: "Gone", state: "unpublished" }));
    state.publications.push(
      publication({
        draft_id: "a",
        live_url: "https://content.example.com/gone",
        published_at: "2026-09-02T09:00:00.000Z",
        unpublished_at: "2026-09-05T09:00:00.000Z",
      })
    );
    const [entry] = manifest().pages;
    expect(entry?.unpublishedAt).toEqual(new Date("2026-09-05T09:00:00.000Z"));
  });

  it("a never-published page carries three explicit nulls, not absent keys", async () => {
    state.pages.push(page({ id: "a", title: "Waiting", state: "in_review" }));
    const [entry] = manifest().pages;
    for (const key of ["publishedAt", "liveUrl", "unpublishedAt"] as const) {
      expect(Object.hasOwn(entry as object, key), `${key} is an absent key`).toBe(true);
      expect(entry?.[key]).toBeNull();
    }
  });
});

describe("the names are safe", () => {
  it("two pages sharing a title get -2, in manifest order", async () => {
    state.pages.push(
      page({ id: "a", title: "Same title", created_at: "2026-09-01T00:00:00.000Z" }),
      page({ id: "b", title: "Same title", created_at: "2026-09-02T00:00:00.000Z" })
    );
    expect(manifest().pages.map((p) => p.path)).toEqual([
      "pages/same-title.md",
      "pages/same-title-2.md",
    ]);
  });

  it("a title carrying path separators and dots still yields a safe pages/<slug>.md", async () => {
    state.pages.push(page({ id: "a", title: "../../etc/passwd .. hello" }));
    const [entry] = manifest().pages;
    expect(entry?.path).toBe("pages/etc-passwd-hello.md");
    expect(entry?.title).toBe("../../etc/passwd .. hello");
  });

  it("no two pages share a file name, whatever their titles slug to", () => {
    expect(slugsFor(["a", "A!", "a 2"])).toEqual(["a", "a-2", "a-2-2"]);
  });

  it("a title with nothing sluggable in it still gets a file name", async () => {
    state.pages.push(page({ id: "a", title: "—  …  —" }));
    expect(manifest().pages[0]?.path).toBe("pages/page.md");
  });
});

it("reads every page and every publication past 1,000 rows", async () => {
  const ids = Array.from({ length: 1001 }, (_, n) => String(n).padStart(4, "0"));
  db.seed("drafts", ids.map((id) => ({ id, site_id: "s1", title: id, body_md: "", state: "published", created_at: "2026-09-01T00:00:00.000Z" })));
  db.seed("publications", ids.map((id) => ({ id, draft_id: id, site_id: "s1", live_url: null, published_at: null, unpublished_at: null })));
  const [pages, publications] = [await supabaseExportStore().pages("s1"), await supabaseExportStore().publications("s1")];
  expect([pages.ok && pages.pages.length, publications.ok && publications.publications.length]).toEqual([1001, 1001]);
});
