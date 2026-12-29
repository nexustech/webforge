import { type NodeDoc, RESERVED_NODE_PROPS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { BEHAVIOUR_SCRIPTS } from "../behaviours.js";
import { pageOf } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";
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

  // What every element keeps of its own isn't a component's to use: Pricing's line of text called
  // `note` published the person's private note on the section (#3010).
  it("names no field after what every element keeps for itself", () => {
    expect([...RESERVED_NODE_PROPS]).toContain("note");
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      const taken = Object.keys(def.fields).filter((name) => RESERVED_NODE_PROPS.has(name));
      expect(taken, type).toEqual([]);
    }
  });

  it("draws no element's private note", () => {
    const note = "Swap this photo before launch";
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      const node: NodeDoc = { type, props: { ...def.defaults, id: "noted", note } };
      const html = renderNodesToHtml([node], siteLibrary, EDITOR_RENDER_CONTEXT);
      expect(html, type).not.toContain(note);
    }
  });

  // The Edit panel has a field for these alone (#3043): a click on the canvas can't open the item.
  it("names each rich text an item hides while it's closed, and no other", () => {
    const folded: string[] = [];
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind !== "richtext") continue;
        const node: NodeDoc = {
          type,
          props: { ...def.defaults, showText: true, id: "it", [name]: "<p>Folded away?</p>" },
        };
        const page = pageOf(renderNodesToHtml([node], siteLibrary, EDITOR_RENDER_CONTEXT));
        const hidden = [...page.querySelectorAll("details:not([open]) > :not(summary)")].some(
          (closed) => closed.textContent?.includes("Folded away?"),
        );
        if (hidden) folded.push(`${type}.${name}`);
      }
    }
    const named = Object.entries(siteLibrary.components).flatMap(([type, def]) =>
      def.foldedField === undefined ? [] : [`${type}.${def.foldedField}`],
    );
    expect(folded).toEqual(["FaqItem.answer", "AccordionItem.text"]);
    expect(named).toEqual(folded);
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
