// The old scan's address: a press from a tab opened before, or a form sent without JavaScript, leads to the free page.
import { expect, it } from "vitest";
import { POST } from "@/app/api/scan/route";

const URL_ = "https://reachkit.example/api/scan";
const json = (value: string): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value }) });

it("a scan press leads to the free page with the website kept", async () => {
  expect(await (await POST(new Request(URL_, json("Bakery.example")))).json()).toEqual({ ok: true, location: "/first-page?website=Bakery.example" });
  // Cut in the middle of an emoji.
  expect((await POST(new Request(URL_, json(`${"a".repeat(299)}\u{1F370}`)))).status).toBe(200);
  const form = await POST(new Request(URL_, { method: "POST", body: new URLSearchParams({ value: "bakery.example" }) }));
  expect([form.status, form.headers.get("location")]).toEqual([303, "https://reachkit.example/first-page?website=bakery.example"]);
});
