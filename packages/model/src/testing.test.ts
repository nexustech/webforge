import { describe, expect, it } from "vitest";
import { siteDocSchema } from "./site-doc.js";
import { pngHeader, testFile, testHash, testImage, testNode, testSite } from "./testing.js";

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

describe("pngHeader (#2746)", () => {
  it("is the start of a PNG claiming its size, as the hand-written headers were", () => {
    // The 30,000 × 30,000 claim three tests wrote out by hand, byte for byte.
    expect(pngHeader(30_000, 30_000, 29)).toEqual(
      new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0,
        0x75, 0x30, 0, 0, 0x75, 0x30, 8, 6, 0, 0, 0,
      ]),
    );
    expect(pngHeader(640, 427)).toHaveLength(33);
  });
});
