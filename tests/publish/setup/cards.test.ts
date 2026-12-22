// tests/publish/setup/cards.test.ts — SPEC §5: the hosted address's one DNS record.
import { describe, expect, it } from "vitest";
import { dnsRecordFor } from "@/lib/publish/setup/cards";
import { HOSTED_SUBDOMAIN_LABEL } from "@/lib/config/constants";

const TARGET = "content.dev.reachkit.app";

describe('c2 — "a blog on their own domain is pre-selected, and the DNS record they will need is shown to them once their site address is known"', () => {
  it("the record is §9's content.{customer-domain} CNAME, pointed at the edge binding", () => {
    expect(dnsRecordFor({ siteDomain: "example.com", cnameTarget: TARGET })).toEqual({
      type: "CNAME",
      name: `${HOSTED_SUBDOMAIN_LABEL}.example.com`,
      value: TARGET,
    });
  });

  it("the edge hostname is never a string in the card — it is only ever what the caller passed", () => {
    const record = dnsRecordFor({ siteDomain: "example.com", cnameTarget: "somewhere.else.test" });
    expect("value" in record && record.value).toBe("somewhere.else.test");
  });
});

describe('c2 — "one written line says the record appears once they have entered their site address, rather than a blank or a placeholder standing where it will sit"', () => {
  it("no site address yields the pending shape, carrying its own key", () => {
    expect(dnsRecordFor({ siteDomain: null, cnameTarget: TARGET })).toEqual({
      pending: "no_domain_yet",
      copy: "setup.destination.dnsPending",
    });
  });
});
