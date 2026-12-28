import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { levelIn } from "../check.js";
import { findIn } from "../test-site.test-helper.js";
import { buttonLinksRule } from "./content.js";

const PAGE_LINK = { kind: "url", href: "https://example.com/order" };

describe("buttons without a link (#1256)", () => {
  it("finds each kind of button with text and no link: Should fix, even to publish", () => {
    const site = testSite([
      testNode("Hero", "hero", { buttonLabel: "Book a table", buttonLink: "" }),
      testNode("CallToAction", "cta", { buttonLabel: "Download for Windows" }),
      testNode("Section", "box", {
        content: [testNode("Button", "button", { label: "Order now", link: "   " })],
      }),
      testNode("Pricing", "plans", {
        items: [testNode("PricingPlan", "plan", { name: "Basic", buttonLabel: "Choose" })],
      }),
    ]);
    const home = site.homePageId;
    const at = (nodeId: string) => ({ kind: "element", on: home, nodeId });

    expect(findIn(buttonLinksRule, site)).toEqual([
      { key: `${home}/hero/buttonLink`, place: at("hero") },
      { key: `${home}/cta/buttonLink`, place: at("cta") },
      { key: `${home}/button/link`, place: at("button") },
      { key: `${home}/plan/link`, place: at("plan") },
    ]);
    expect(levelIn(buttonLinksRule, "export")).toBe("should");
    expect(levelIn(buttonLinksRule, "publish")).toBe("should");
  });

  it("finds a Hero's second button with text and no link, as its first (HH-5)", () => {
    const site = testSite([
      testNode("Hero", "hero", {
        buttonLabel: "Book a table",
        buttonLink: PAGE_LINK,
        secondButtonLabel: "See the menu",
        secondButtonLink: "",
      }),
      testNode("Hero", "empty", {
        buttonLabel: "Book",
        buttonLink: PAGE_LINK,
        secondButtonLabel: "",
      }),
    ]);
    const home = site.homePageId;

    expect(findIn(buttonLinksRule, site)).toEqual([
      {
        key: `${home}/hero/secondButtonLink`,
        place: { kind: "element", on: home, nodeId: "hero" },
      },
    ]);
  });

  it("finds an FAQ's button with text and no link (#1609)", () => {
    const site = testSite([
      testNode("Faq", "faq", { buttonLabel: "Get in touch", buttonLink: "", items: [] }),
      testNode("Faq", "linked", { buttonLabel: "Call us", buttonLink: PAGE_LINK, items: [] }),
      testNode("Faq", "none", { buttonLine: "Ring the bell.", items: [] }),
    ]);
    const home = site.homePageId;

    expect(findIn(buttonLinksRule, site)).toEqual([
      { key: `${home}/faq/buttonLink`, place: { kind: "element", on: home, nodeId: "faq" } },
    ]);
  });

  it("passes a button that isn't drawn: a Header's switched off, a Hero's behind its sign-up", () => {
    const site = testSite([
      testNode("Hero", "signup", { under: "signup", buttonLabel: "Book", buttonLink: "" }),
    ]);
    const header = (button: boolean) => [
      testNode("Header", "header", { button, buttonLabel: "Call us", buttonLink: "" }),
    ];

    site.layout.header = header(false);
    expect(findIn(buttonLinksRule, site)).toEqual([]);
    site.layout.header = header(true);
    expect(findIn(buttonLinksRule, site)).toMatchObject([{ key: "header/header/buttonLink" }]);
  });

  it("finds one of the site's own components with a button whose link isn't chosen (#2937)", () => {
    const own = testComponent("pricecard0000000", {
      fields: { link: { kind: "link", label: "Link" } },
      defaults: {},
    });
    const site = testSite([
      testNode(own.type, "card"),
      testNode(own.type, "off", { hidden: true }),
    ]);
    site.components[own.id] = own;
    const placesIn = (html: string) =>
      findIn(buttonLinksRule, site, {
        catalogue: catalogueWith([own], () => () => ({ html })),
      }).map(({ place }) => place);
    const button = (place: string, words = "Order") =>
      `<p>Cakes</p><a class="btn"${place}>${words}</a>`;

    expect(placesIn(button(' data-wf-field="-"'))).toEqual([
      { kind: "element", on: site.homePageId, nodeId: "card" },
    ]);
    // Only an icon in it (#2937).
    const icon = '<svg viewBox="0 0 24 24"><path d="M4 12h16"></path></svg>';
    expect(placesIn(button(' data-wf-field="-"', icon))).toHaveLength(1);
    // One chosen, one the component gave no link itself, one with nothing in it, and no button.
    expect(placesIn(button(' data-wf-field="link"'))).toEqual([]);
    expect(placesIn(button(""))).toEqual([]);
    expect(placesIn(button(' data-wf-field="-"', ""))).toEqual([]);
    expect(placesIn("<p>Cakes</p>")).toEqual([]);
  });

  it("passes a button with a link, one with no text, and a hidden one", () => {
    const site = testSite([
      testNode("Hero", "linked", { buttonLabel: "Book", buttonLink: PAGE_LINK }),
      testNode("CallToAction", "typed", { buttonLabel: "Call", buttonLink: "tel:+441234567890" }),
      testNode("CallToAction", "untitled", { buttonLabel: "  ", buttonLink: "" }),
      testNode("Hero", "hidden", { buttonLabel: "Book", buttonLink: "", hidden: true }),
    ]);

    expect(findIn(buttonLinksRule, site)).toEqual([]);
  });
});
