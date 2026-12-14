// @vitest-environment happy-dom
import { renderNodesToHtml, siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { previewContext, SAMPLE_LIST, sampleNode } from "./preview-samples.js";
import { showsAnything } from "./section-preview.js";

describe("the Add panel's previews as the section looks once filled in (#1175)", () => {
  /** A section as its preview draws it: its defaults and sample, with sample site details. */
  const sampled = (type: string) => {
    const node = sampleNode(siteLibrary, type);
    if (node === undefined) throw new Error(`no ${type}`);
    const page = document.createElement("div");
    page.innerHTML = renderNodesToHtml([node], siteLibrary, previewContext());
    return page;
  };
  const sections = Object.entries(siteLibrary.components)
    .filter(([, definition]) => definition.place === "section")
    .map(([type]) => type);

  it("draws every section with something to see, a Section with its sample heading and text", () => {
    for (const type of sections) {
      expect([type, showsAnything(sampled(type).innerHTML)]).toEqual([type, true]);
    }
    // A Section's sample (#1450): an instruction, so no one keeps it as their own words (T10).
    const section = sampled("Section");
    expect(section.querySelector(".site-heading")?.textContent).toBe("A heading for this section");
    expect(section.querySelector(".site-text")?.textContent).toBe(
      "Write something for this section.",
    );
    // A sample never goes on the page: the Section added is empty.
    expect(siteLibrary.components.Section?.defaults.content).toEqual([]);
  });

  it("draws each section's items, and what the site gives it as samples, never the site's own", () => {
    // A Gallery's images: the space each takes.
    expect(sampled("Gallery").querySelectorAll(".site-gallery-image")).toHaveLength(6);
    // The FAQ's, Features' and Stats' own sample items.
    expect(sampled("Faq").textContent).toContain("When are you open?");
    // Latest posts: three sample posts, newest first.
    const posts = sampled("LatestPosts").textContent;
    expect(posts).toContain("Our new opening hours");
    expect(posts).toContain("A look behind the scenes");
    // Contact buttons and details: a sample phone number and email address.
    const buttons = sampled("ContactButtons");
    expect(buttons.querySelector('a[href^="tel:"]')).not.toBeNull();
    expect(buttons.querySelector('a[href^="mailto:hello@example.com"]')).not.toBeNull();
    expect(sampled("ContactDetails").textContent).toContain("01632 960123");
    // A sample never goes on the page: the Gallery added is empty.
    expect(siteLibrary.components.Gallery?.defaults.images).toEqual([]);
  });

  it("gives the same sample node each time, so its drawing is kept, and none for a type it hasn't", () => {
    expect(sampleNode(siteLibrary, "Gallery")).toBe(sampleNode(siteLibrary, "Gallery"));
    expect(sampleNode(siteLibrary, "NoSuchKind")).toBeUndefined();
  });
});

describe("the preview's words (#1736)", () => {
  it("lists the sample details without a comma before and, as British English does", () => {
    expect(SAMPLE_LIST.format(["phone number", "email address", "address"])).toBe(
      "phone number, email address and address",
    );
  });
});
