import type { SiteSnapshot } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { describe, expect, it } from "vitest";
import { itemHtmlFor } from "./item-html.js";

const job = (pageId: string, nodeId: string, snapshot: SiteSnapshot = sampleSite()) => ({
  type: "item-html" as const,
  snapshot,
  sizes: { "hero-photo": { width: 1600, height: 1000 } },
  pageId,
  nodeId,
});

describe("itemHtmlFor (3.14)", () => {
  it("answers with the item as the export writes it, or null when it isn't there", () => {
    const hero = itemHtmlFor(job("home", "hero"), siteLibrary);
    expect(hero.type === "item-html" && hero.html).toContain("assets/img/hero-1600.webp");
    expect(itemHtmlFor(job("home", "nothing"), siteLibrary)).toEqual({
      type: "item-html",
      html: null,
    });
  });

  it("answers with nothing for an item this version can't show, as the export leaves it out (#2158)", () => {
    const site = sampleSite();
    const unknown = {
      ...site,
      layout: { ...site.layout, header: [{ type: "NoSuchThing", props: { id: "x" } }] },
    };

    expect(itemHtmlFor(job("home", "x", unknown), siteLibrary)).toEqual({
      type: "item-html",
      html: "",
    });
  });

  it("fails without details when the item can't be drawn", () => {
    const site = sampleSite();
    const broken = {
      ...site,
      layout: { ...site.layout, header: [{ type: "Broken", props: { id: "x" } }] },
    };
    const library = {
      components: {
        ...siteLibrary.components,
        Broken: {
          ...siteLibrary.components.Heading!,
          render: () => {
            throw new Error("Can't draw this");
          },
        },
      },
    };

    expect(itemHtmlFor(job("home", "x", broken), library)).toEqual({
      type: "item-html-failed",
    });
  });
});
