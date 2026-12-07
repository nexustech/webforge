import { describe, expect, it } from "vitest";
import { siteDocSchema } from "./site-doc.js";
import { testFile, testHash, testImage, testNode, testSite } from "./testing.js";

// The builders of tests' sites (#1980): what they make is a site, an element and Media items as
// the model checks them, so a test that builds with them starts from something valid.

describe("the builders of tests' sites (#1980)", () => {
  it("make a valid site, its home page holding the elements given", () => {
    const heading = testNode("Heading", "heading", { text: "Fresh bread" });
    const site = testSite([heading]);

    expect(siteDocSchema.safeParse(site).success).toBe(true);
    expect(site.pages[site.homePageId]?.doc.content).toEqual([heading]);
    expect(site.settings.general.name).toBe("Bakery");
  });

  it("apply changes over the site once it's made", () => {
    const photo = testImage("photo");
    const menu = testFile("menu", 2048);
    const site = testSite([], { media: { [photo.id]: photo, [menu.id]: menu } });

    expect(siteDocSchema.safeParse(site).success).toBe(true);
    expect(Object.keys(site.media)).toEqual(["photo", "menu"]);
  });

  it("make Media items with their own hashes, and take changes", () => {
    expect(testImage("photo", { alt: "" })).toMatchObject({ kind: "image", alt: "" });
    expect(testFile("menu", 10)).toMatchObject({ kind: "file", size: 10 });
    expect(testFile("menu", 10, { name: "Menu" })).toMatchObject({ name: "Menu", size: 10 });
    expect(testHash()).toMatch(/^a{64}$/);
    expect(testHash("f")).toHaveLength(64);
  });
});
