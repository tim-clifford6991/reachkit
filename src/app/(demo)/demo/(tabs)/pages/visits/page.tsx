import Page, { metadata } from "@/app/(account)/app/(tabs)/pages/page";
import { demo } from "@/app/(demo)/demo/_demo";

export { metadata };
// A static copy drops the query, so the Visits tile's `?from=visits` drill-down is an address of its own here.
export default demo(() => <Page searchParams={Promise.resolve({ from: "visits" })} />);
