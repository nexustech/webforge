import type { MediaMeta } from "@webforge/model";
import { testFile, testHash, testImage, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { findIn } from "../test-site.test-helper.js";
import { largeFilesRule, largeImagesRule, templateImagesRule } from "./media.js";

const media = (...items: MediaMeta[]) => Object.fromEntries(items.map((item) => [item.id, item]));

describe("large images", () => {
  it("lists each image the site shows that is over 4000 px wide or tall, once", () => {
    const site = testSite(
      [
        testNode("Image", "a", { image: { mediaId: "wide" } }),
        testNode("Image", "b", { image: { mediaId: "wide" } }),
        testNode("Image", "c", { image: { mediaId: "tall" } }),
        testNode("Image", "d", { image: { mediaId: "fine" } }),
        testNode("Image", "e", { image: { mediaId: "media-gone" } }),
      ],
      {
        media: media(
          testImage("wide", { width: 6000, height: 4000 }),
          testImage("tall", { width: 3000, height: 4001 }),
          testImage("fine", { width: 4000, height: 4000 }),
          testImage("unused", { width: 8000, height: 6000 }),
        ),
      },
    );

    expect(findIn(largeImagesRule, site)).toEqual([
      {
        key: "wide",
        place: { kind: "media", mediaId: "wide" },
        values: { name: "wide.jpg", width: 6000, height: 4000 },
      },
      expect.objectContaining({ key: "tall" }),
    ]);
  });
});

describe("large files (F-ED-24)", () => {
  it("tips files over 10 MB that pages or the menu link to, not unlinked ones", () => {
    const link = (mediaId: string) => ({ kind: "file", mediaId });
    const site = testSite(
      [
        testNode("Button", "menu", { label: "Menu", link: link("big") }),
        testNode("Button", "price", { label: "Prices", link: link("small") }),
        testNode("Button", "old", { label: "Old", link: link("hidden"), hidden: true }),
      ],
      {
        media: media(
          testFile("big", 12_000_000),
          testFile("small", 10_000_000),
          testFile("hidden", 50_000_000),
          testFile("unlinked", 50_000_000),
          testImage("photo"),
        ),
      },
    );
    const withMenu = {
      ...site,
      menu: {
        follows: "custom" as const,
        items: [
          {
            id: "item" as never,
            hidden: false,
            kind: "link" as const,
            label: "Brochure",
            link: link("brochure") as never,
          },
        ],
      },
      media: { ...site.media, ...media(testFile("brochure", 20_000_000)) },
    };

    expect(findIn(largeFilesRule, withMenu)).toEqual([
      {
        key: "brochure",
        place: { kind: "media", mediaId: "brochure" },
        values: { name: "brochure.pdf", bytes: 20_000_000 },
      },
      expect.objectContaining({ key: "big" }),
    ]);
  });
});

describe("pictures from the template (4.12b, AIB-7)", () => {
  const template = testHash("c");
  const site = testSite(
    [
      testNode("Image", "a", { image: { mediaId: "workshop" } }),
      testNode("Image", "b", { image: { mediaId: "workshop" } }),
      testNode("Image", "c", { image: { mediaId: "own" } }),
      testNode("Image", "d", { image: { mediaId: "hidden" }, hidden: true }),
    ],
    {
      media: media(
        testImage("workshop", { hash: template }),
        testImage("own", { hash: testHash("d") }),
        testImage("hidden", { hash: template }),
        testImage("unused", { hash: template }),
      ),
    },
  );

  it("tips each picture the site shows that is still a template's, once", () => {
    expect(
      templateImagesRule.check({ site, catalogue: CATALOGUE, templateImages: new Set([template]) }),
    ).toEqual([
      {
        key: "workshop",
        place: { kind: "media", mediaId: "workshop" },
        values: { name: "workshop.jpg" },
      },
    ]);
  });

  it("finds none without the templates' pictures to compare with", () => {
    expect(findIn(templateImagesRule, site)).toEqual([]);
  });
});
