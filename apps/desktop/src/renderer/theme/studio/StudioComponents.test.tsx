import { testComponent } from "@webforge/model/testing";
import {
  EDITOR_RENDER_CONTEXT,
  renderNodesToHtml,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { previewContext, showsAnything } from "../../add/index.js";
import { type Kind, lookKinds, previewNode, previewTypeOf } from "./StudioComponents.js";

/** As the canvas and the item previews draw: a button without a link greyed, with its hint. */
const canvas = { ...EDITOR_RENDER_CONTEXT, elementHint: () => "[hint]" };

describe("Theme Studio's sample nodes (#1256)", () => {
  it("draws each kind's buttons as links, as on a site, not greyed for want of one", () => {
    for (const type of ["Button", "Hero", "CallToAction", "Pricing"]) {
      const html = renderNodesToHtml([previewNode(siteLibrary, type)], siteLibrary, canvas);

      expect(html, type).toMatch(/<a class="btn/);
      expect(html, type).not.toContain("btn-disabled");
      expect(html, type).not.toContain("[hint]");
    }
  });

  it("draws the subtitle of a kind whose text has a switch, so its look shows (#2947)", () => {
    const html = renderNodesToHtml([previewNode(siteLibrary, "Testimonials")], siteLibrary, canvas);

    expect(html).toContain("Say in a sentence who your customers are.");
  });

  it("gives the same node each time, so its drawing is kept", () => {
    expect(previewNode(siteLibrary, "Hero")).toBe(previewNode(siteLibrary, "Hero"));
  });
});

describe("Theme Studio's kinds", () => {
  it("leave out a site's own component, even one with a field named as a look's (#2803)", () => {
    const own = testComponent("pricecard0000000", {
      fields: { hover: { kind: "text", label: "Hover" } },
      defaults: { hover: "x" },
    });

    expect(lookKinds(withStoredComponents(siteLibrary, [own]))).toEqual(lookKinds(siteLibrary));
  });
});

describe("Components' previews show something to see a look against (#1450)", () => {
  const kinds = lookKinds(siteLibrary).flatMap((group) => group.kinds);
  /** `kind`'s preview as Theme Studio draws it: its sample node, with sample details. */
  const drawn = (kind: Kind) =>
    renderNodesToHtml(
      [previewNode(siteLibrary, previewTypeOf(siteLibrary, kind))],
      siteLibrary,
      previewContext(),
    );

  it("draws every kind with something in it but a Spacer", () => {
    expect(kinds.length).toBeGreaterThan(40);
    // A Spacer's preview is its height alone: space is what it is.
    expect(kinds.filter((kind) => !showsAnything(drawn(kind))).map(({ type }) => type)).toEqual([
      "Spacer",
    ]);
  });

  it("loads nothing from the web", () => {
    const loading = kinds.filter((kind) => /\b(src|srcset|poster)="https?:/.test(drawn(kind)));
    expect(loading.map(({ type }) => type)).toEqual([]);
  });

  it("draws the kinds that show what the site gives them with sample details", () => {
    const of = (type: string) => drawn({ type, label: type });
    expect(of("Section")).toContain("A heading for this section");
    expect(of("Carousel")).toContain("Say what this slide shows.");
    // Reserved addresses, which go nowhere.
    expect(of("SocialLinks")).toContain('href="https://example.com/instagram"');
    expect(of("PostTags")).toContain("Opening times");
    expect(of("ShareButtons")).toContain(encodeURIComponent("https://example.com/"));
    // An embed's frame, empty: its shape, corners and colours, without the video or map, which
    // would load from the web.
    expect(of("EmbedVideo")).toMatch(/<div class="site-embed [^"]*aspect-video"><\/div>/);
    expect(of("EmbedMap")).toMatch(/<div class="site-embed [^"]*h-80 md:h-96"><\/div>/);
  });
});
