import { RESERVED_NODE_PROPS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { BEHAVIOUR_SCRIPTS } from "../behaviours.js";
import { siteLibrary, starterLayout, starterNotFoundPage, starterPage } from "./index.js";

describe("siteLibrary", () => {
  it("names components with glossary terms", () => {
    const labels = Object.fromEntries(
      Object.entries(siteLibrary.components).map(([type, def]) => [type, def.label]),
    );

    // The catalogue's names; a family added later adds its own.
    expect(labels).toMatchObject({
      Header: "Header",
      Footer: "Footer",
      Section: "Section",
      Hero: "Hero",
      TextSection: "Text",
      TextImage: "Text + Image",
      CallToAction: "Call to action",
      Faq: "FAQ",
      FaqItem: "Question",
      Heading: "Heading",
      Text: "Text",
      Carousel: "Carousel",
      CarouselSlide: "Slide",
    });
  });

  // A person's private note on a section would be drawn on their site by a field called `note`.
  it("takes no name for a field that every element keeps something of its own in (#1585)", () => {
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      const taken = Object.keys(def.fields).filter((name) => RESERVED_NODE_PROPS.has(name));
      expect(taken, type).toEqual([]);
    }
  });

  it("only lets slots hold components that exist", () => {
    for (const def of Object.values(siteLibrary.components)) {
      for (const field of Object.values(def.fields)) {
        if (field.kind === "slot") {
          for (const type of field.allow ?? []) {
            expect(siteLibrary.components[type]).toBeDefined();
          }
        }
      }
    }
  });

  it("says where each component goes, and groups the ones the Add panel offers (ADR 0005)", () => {
    const places = Object.fromEntries(
      Object.entries(siteLibrary.components).map(([type, def]) => [type, def.place ?? "element"]),
    );

    expect(places).toMatchObject({
      Header: "layout",
      Footer: "layout",
      Section: "section",
      Hero: "section",
      TextSection: "section",
      TextImage: "section",
      CallToAction: "section",
      Faq: "section",
      FaqItem: "child",
      Heading: "element",
      Text: "element",
      Carousel: "element",
      CarouselSlide: "child",
    });
    for (const def of Object.values(siteLibrary.components)) {
      const offered = def.place === undefined || def.place === "section" || def.place === "element";
      expect(def.category !== undefined).toBe(offered);
    }
  });

  it("has a script for every behaviour a component declares", () => {
    for (const def of Object.values(siteLibrary.components)) {
      // As its defaults ask, for one that asks by its values (their names are typed by the files).
      const declared =
        typeof def.behaviours === "function"
          ? def.behaviours(def.defaults)
          : (def.behaviours ?? []);
      for (const name of declared) {
        expect(BEHAVIOUR_SCRIPTS[name]).toContain("(() => {");
      }
    }
  });
});

describe("starter content", () => {
  it("starts with a section holding a heading and text", () => {
    const page = starterPage();

    expect(page.content.map((node) => node.type)).toEqual(["Section"]);
    expect(
      (page.content[0]?.props.content as { type: string }[] | undefined)?.map((n) => n.type),
    ).toEqual(["Heading", "Text"]);
  });

  it("gives the 'Page not found' page a heading and a message, with no links (F-ED-20)", () => {
    const page = starterNotFoundPage();
    const section = page.content[0]?.props.content as { type: string; props: { text: string } }[];

    expect(section.map((node) => node.type)).toEqual(["Heading", "Text"]);
    expect(JSON.stringify(page)).not.toContain("href");
    expect(section[0]?.props.text).toBe("Sorry, this page doesn't exist");
  });

  it("puts the site name in the header, bound to Site Settings' name", () => {
    expect(starterLayout("Rosa's Bakery")).toEqual({
      header: [
        {
          type: "Header",
          props: {
            id: "header",
            siteName: "Rosa's Bakery",
            bindings: { siteName: "general.name" },
          },
        },
      ],
      // With no columns yet (HF-4, 5.39).
      footer: [
        { type: "Footer", props: { id: "footer", text: "Thanks for visiting.", columns: [] } },
      ],
    });
  });
});
