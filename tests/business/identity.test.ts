// Who runs a site, as its structured data says. Type names as `parse.ts`
// keeps them, from the customer panel: a local trade and a theme
// that labels only its breadcrumbs.
import { describe, expect, it } from "vitest";
import { identityOf } from "@/lib/business/identity";

describe("who the labels say runs the site", () => {
  it("a local plumber's home page is a local business, named by its most specific type", () => {
    expect(identityOf(["website", "plumber", "localbusiness"])).toEqual({ kind: "local_business", type: "Plumber" });
  });

  it("labels that name no one say nothing about who runs the site", () => {
    expect(identityOf(["breadcrumblist"])).toBeNull();
    expect(identityOf(["website", "imageobject"])).toBeNull();
    expect(identityOf(["webpage", "article", "faqpage", "product"])).toBeNull();
    expect(identityOf([])).toBeNull();
  });
});
