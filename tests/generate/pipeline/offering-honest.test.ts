// SPEC §7, nothing invented (SEO shape ruling on issue 1618, 2026-10-20): an
// offering page for a list-shaped search leaves the search's "best" and
// "top" words out of its title, its H1 and its description, unless the
// business's own pages state them. Laid out by code; no model.
import "../env";
import { describe, expect, it } from "vitest";
import { packToday, unsupported } from "../../../src/lib/fact-changes/correct";
import { batteryBasis } from "../../../src/lib/generate/pipeline/battery";
import { forItsBuyers } from "../../../src/lib/generate/pipeline/buyers";
import { layoutPage } from "../../../src/lib/generate/pipeline/compose";
import { titleOf, titleRuleFor, unclaimedSuperlatives } from "../../../src/lib/generate/pipeline/title";
import { titleFaults } from "../../../src/lib/generate/rules/title";
import { buildPack } from "../../../src/lib/generate/pipeline/pack";
import { AT, opportunity, pack, report, siteInputs } from "../fixtures";
import type { PageParts } from "../../../src/lib/generate/pipeline/write";
import { TEMPLATES } from "../../../src/lib/generate/templates";
import type { WrittenType } from "../../../src/lib/opportunities/content-type";

const SEARCH = "best dentist portland";

const PARTS: PageParts = {
  slug: "dentist-portland",
  description: "The best dentist in Portland for a cleaning: $95, evenings and Saturdays, booked online in two minutes.",
  answer: "A cleaning at the practice costs $95 and takes forty minutes, with evening and Saturday times you can book online.",
  takeaways: ["A cleaning is $95.", "Evenings and Saturdays.", "Booked online."],
  sections: [{ key: "what", heading: "What is a cleaning at the practice?", body: "A forty-minute cleaning and check." }],
  closing: "Book a cleaning online.",
  faq: [],
  updated: "",
};

function offeringPack(type: WrittenType, stated: string[] = []) {
  const base = pack();
  return pack({ type, target: { question: SEARCH, searches: [SEARCH] }, facts: [...base.facts, ...stated.map((passage) => ({ ...base.facts[0]!, passage }))], pages: [] });
}

function laidFor(type: WrittenType, stated: string[] = []) {
  return layoutPage(PARTS, TEMPLATES[type], { title: titleOf(offeringPack(type, stated)), facts: stated, promises: [], names: ["Portland"], unclaimed: unclaimedSuperlatives(offeringPack(type, stated)) }).body;
}

describe("an offering page claims no superlative its own pages do not state", () => {
  it("its title, H1 and description drop the search's best", () => {
    const body = laidFor("offering");
    expect(body.title).toBe("Dentist Portland");
    expect(body.heading).toBe(body.title);
    expect(body.description).not.toMatch(/\bbest\b/i);
    expect(body.description).toMatch(/^The dentist in Portland/);
    // The title check reads the search without the word too, so it does not stop the title.
    expect(titleFaults(body.title, titleRuleFor(offeringPack("offering"), { description: body.description }))).not.toContain("term");
  });

  it("keeps it where the business's own pages say it", () => {
    expect(laidFor("offering", ["Voted best dentist in Portland by readers of the Portland Mercury, 2025."]).title).toMatch(/^Best dentist/i);
  });

  it("a listicle on the same search keeps its words", () => {
    expect(laidFor("listicle").description).toMatch(/\bbest\b/);
  });
});

describe("a page states no term the business gives only to its other buyers", () => {
  const kept = (domain: string, buyer: string, search: string, read: [string, string][], promises: string[] = []) => {
    const facts = read.map(([path, passage]) => ({ fact: { passage, url: path.startsWith("http") ? path : `https://${domain}${path}`, readAt: new Date(0) }, sourceText: passage }));
    const out = forItsBuyers({ facts, profile: { job: null, products: [], audience: [], promises, vocabulary: [] } }, { domain, searches: [search], fitUrl: null, buyer });
    return [...out.facts.map(({ fact }) => read.findIndex(([, passage]) => passage === fact.passage)), ...out.profile!.promises];
  };
  const plumber: [string, string][] = [["/prices", "A call-out is £60."], ["/commercial-plumbing/contracts", "No call-out fee on a service contract."], ["/commercial-plumbing/contracts", "We look after shops and schools."]];
  const roaster: [string, string][] = [["/", "Kostenloser Versand ab 40 €."], ["https://geschaeftskunden.roester-example.de/", "Kostenlose Lieferung am nächsten Tag auf Rechnung."]];

  it.each([
    ["a home page of a plumber with two kinds of buyer", kept("plumber-example.co.uk", "homeowners in Leeds", "boiler repair leeds", plumber, ["No call-out fee", "A call-out is £60"]), [0, 2, "A call-out is £60"]],
    ["its page for businesses", kept("plumber-example.co.uk", "homeowners in Leeds", "commercial plumbing leeds", plumber, ["No call-out fee"]), [0, 1, 2, "No call-out fee"]],
    ["a German roaster's home page", kept("roester-example.de", "Kaffeetrinker zu Hause", "kaffee abo", roaster, ["Lieferung am nächsten Tag"]), [0]],
    ["software sold to one kind of buyer", kept("app-example.com", "small businesses", "invoicing software", [["/business", "€20 a month, cancel any time."], ["/", "€9 a month."]], ["Cancel any time"]), [0, 1, "Cancel any time"]],
  ])("%s", (_, got, want) => expect(got).toEqual(want));

  it("a corrected page is given the profile a fresh one is", () => {
    const profile = { job: null, products: [], audience: ["homeowners in Leeds"], promises: ["No call-out fee", "A call-out is £60"], vocabulary: [] };
    const facts = plumber.map(([path, passage]) => ({ fact: { passage, url: `https://plumber-example.co.uk${path}`, readAt: AT }, sourceText: passage }));
    const site = siteInputs({ businessName: "Leeds Plumbing", domain: "plumber-example.co.uk" }), topic = opportunity({ targetQuery: "boiler repair leeds", title: "boiler repair leeds" });
    const fresh = buildPack({ type: "offering", opportunity: topic, site, category: "plumbing", byline: null, voice: null, profile, facts, research: { facts: [], products: [] }, report: report(), sitePages: [], links: [], now: AT });
    expect(fresh.profile!.promises).toEqual(["A call-out is £60"]);
    expect((packToday({ ...fresh, profile }, { facts, profile, site, opportunity: topic }, "en") as typeof fresh).profile).toEqual(fresh.profile);
  });

  it("a corrected page keeps a passage its site only reworded, and loses one whose figure is gone", () => {
    const url = "https://plants-example.co.uk/offices", at = { url, readAt: AT.toISOString() };
    const facts = [{ fact: { passage: "Offices get 37 plants for £240 each month.", url, readAt: AT }, sourceText: "Offices get 37 plants for £240 each month. Delivery is £12." }];
    const held = { ...pack(), facts: [{ passage: "It includes 37 plants a month for £240.", ...at }, { passage: "Delivery is £9.", ...at }] };
    const world = { facts, profile: null, site: siteInputs({ domain: "plants-example.co.uk" }), opportunity: opportunity({ targetQuery: "office plants" }) };
    expect((packToday(held, world, "en") as typeof held).facts).toEqual([held.facts[0]]);
    const words = { title: "", heading: null, description: null, faq: [], body: "It includes 37 plants a month for £240.\n\nDelivery is £9." };
    const basis = batteryBasis({ pack: packToday(held, world, "en") as typeof held, opportunity: world.opportunity, site: world.site, facts });
    expect(unsupported(words, basis, held.facts.map((fact) => fact.passage))).toEqual(["Delivery is £9."]);
  });
});
