import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE } from "./catalogue-data.js";
import { choosesColour, TEXT_FIELDS, textsByColour } from "./text-by-colour.js";

type Props = Readonly<Record<string, unknown>>;

const GRADIENT = { lookGradientDirection: "toRight" };
const facts = {
  componentOf: (type: string) => CATALOGUE[type],
  valuesOf: (node: NodeDoc) => node.props,
};
const section = (props: Props = {}, type = "Section") => testNode(type, "section", props);
const text = (props: Props = {}) => testNode("Text", "text", { text: "<p>Fresh</p>", ...props });

/** For the last of `nodes`: which field of which item decides it, how, and the text's colour. */
const decided = (...nodes: NodeDoc[]) =>
  textsByColour(nodes, facts).map(({ node, field, how, there }) => ({
    by: `${node.props.id} ${field}`,
    how,
    text: there.text,
  }));

describe("TEXT_FIELDS (#2980)", () => {
  it("has every text field of the library and no other, so a new one says what it writes", () => {
    const found = new Set(
      Object.values(siteLibrary.components).flatMap((def) =>
        Object.entries(def.fields).flatMap(([name, { kind }]) =>
          kind === "text" || kind === "richtext" ? [name] : [],
        ),
      ),
    );
    expect([...found].sort()).toEqual(Object.keys(TEXT_FIELDS).sort());
  });
});

describe("choosesColour (#2980)", () => {
  it("is no for a colour left to the theme, as every new Icon's is (#3009)", () => {
    expect(choosesColour(siteLibrary.components.Icon?.defaults ?? {})).toBe(false);
    expect(choosesColour({ color: "default", lookBackground: "theme" })).toBe(false);
    expect(choosesColour({ color: "primary" })).toBe(true);
    expect(choosesColour({ lookBackground: "primary" })).toBe(true);
  });
});

describe("textsByColour (#2980)", () => {
  it("is the nearest Background or gradient chosen behind a text", () => {
    const on = { by: "section lookGradientTo", how: "behind", text: "on-primary--secondary" };
    expect(decided(section(GRADIENT), text())).toEqual([on]);
    expect(decided(section({ ...GRADIENT, title: "Fresh" }, "TextSection"))).toEqual([on]);
    // Its own, over the section's.
    expect(decided(section(GRADIENT), text({ lookBackground: "[#777777]" }))).toEqual([
      { by: "text lookBackground", how: "behind", text: "on-777777" },
    ]);
  });

  it("is nothing on the theme's own pairs, which the Theme tab checks", () => {
    expect(decided(section(), text())).toEqual([]);
    expect(decided(section({ lookBackground: "primary" }), text())).toEqual([]);
    expect(decided(section({ lookBackground: "base-200/50" }), text())).toEqual([]);
    expect(decided(section({ lookHoverColor: "primary" }), text())).toEqual([]);
    // Not one that something shows through: here a picture, so its colours can't be known.
    const picture = { backgroundImage: { mediaId: "shop" } };
    const pale = text({ lookBackground: "[#eeeeee]/60" });
    expect(decided(section(picture), pale)).toMatchObject([{ by: "text lookBackground" }]);
  });

  it("is nothing for a text in a colour chosen on what it's on: that colour's field says so", () => {
    expect(decided(section(GRADIENT), text({ lookColor: "accent" }))).toEqual([]);
    expect(decided(section({ ...GRADIENT, lookColor: "accent" }), text())).toEqual([]);
    // But a Background put under it further in is what changed.
    const pale = text({ lookBackground: "primary" });
    expect(decided(section({ lookColor: "accent" }), pale)).toEqual([
      { by: "text lookBackground", how: "behind", text: "accent" },
    ]);
  });

  it("is the innermost colour hovered, with the boxes further in at rest (#3078)", () => {
    const hovers = (id: string, lookHoverColor: string) =>
      testNode("Columns", id, { lookHoverColor });
    const found = decided(
      section({ lookColor: "accent", lookHoverColor: "neutral" }),
      hovers("box", "primary"),
      hovers("inner", "base-100"),
      text(),
    );
    const hovered = found.filter(({ how }) => how === "hovered").map(({ by }) => by);
    expect(new Set(hovered)).toEqual(
      new Set(["section lookHoverColor", "box lookHoverColor", "inner lookHoverColor"]),
    );
  });

  it("is a colour when hovered, in a chosen Text colour too", () => {
    expect(decided(section({ lookHoverColor: "primary", lookColor: "accent" }), text())).toEqual([
      { by: "section lookHoverColor", how: "hovered", text: "accent" },
    ]);
    // One further in that shows it is asked first, as it may be what decides.
    const shows = text({ lookBackground: "[#1f2937]/80" });
    const both = textsByColour([section({ lookHoverColor: "primary/10" }), shows], facts);
    expect(both.map(({ node, how, under }) => [node.props.id, how, under])).toEqual([
      ["text", "behind", undefined],
      ["section", "hovered", true],
    ]);
    const own = textsByColour(
      [section({ lookBackground: "[#1f2937]/80", lookHoverColor: "primary/10" }), text()],
      facts,
    );
    expect(own.map(({ under }) => under)).toEqual([undefined, undefined]);
    // A solid Background further in covers it.
    const covered = text({ lookBackground: "primary-300" });
    expect(decided(section({ lookHoverColor: "accent-300" }), covered)).toEqual([
      expect.objectContaining({ by: "text lookBackground", how: "behind" }),
    ]);
  });

  it("is a Text colour that goes into a box, said on what it was chosen on", () => {
    const question = [
      testNode("Accordion", "questions", {}),
      testNode("AccordionItem", "question", { title: "When?", text: "<p>Now.</p>" }),
    ];
    const chosen = section({ lookBackground: "primary", lookColor: "primary-content" });
    const [found, ...more] = textsByColour([chosen, ...question], facts);
    expect(more).toEqual([]);
    expect(found).toMatchObject({
      field: "lookColor",
      how: "inBox",
      there: { text: "primary-content", on: "base-100" },
      chosenOn: { text: "primary-content", on: "primary" },
    });
    expect(found?.node.props.id).toBe("section");
    // The box covers the section's Background.
    expect(decided(section(GRADIENT), ...question)).toEqual([]);
  });

  it("is a Text colour that goes onto a tag's tint, and nothing behind it there (#1574)", () => {
    const tags = (props: Props = {}, own: Props = {}) => [
      testNode("List", "tags", { style: "tags", ...props }),
      testNode("ListItem", "tag", { text: "Vegan", ...own }),
    ];
    const [found, ...more] = textsByColour(
      [section({ lookBackground: "base-200", lookColor: "primary" }), ...tags()],
      facts,
    );
    expect(more).toEqual([]);
    expect(found).toMatchObject({
      field: "lookColor",
      how: "inBox",
      there: { text: "primary", on: "primary/20", behind: { on: "base-200" } },
      chosenOn: { text: "primary", on: "base-200" },
    });
    // The tint is the theme's own, whose text reads on it on each of the page's surfaces.
    expect(decided(section({ lookBackground: "base-300" }), ...tags())).toEqual([]);
    // On any other Background it's an outline, so the text is on that.
    expect(decided(section(GRADIENT), ...tags())).toMatchObject([{ by: "section lookGradientTo" }]);
    expect(decided(section(GRADIENT), ...tags({ tagColors: "turns" }))).toEqual([]);
    // A Background of the tag's own takes the tint's place.
    expect(decided(section(), ...tags({}, { lookBackground: "[#777777]" }))).toMatchObject([
      { by: "tag lookBackground", how: "behind", text: "on-777777" },
    ]);
  });

  it("is nothing where there's no text: none written, one left out, or one in its own colour", () => {
    const on = (...nodes: NodeDoc[]) => decided(section(GRADIENT), ...nodes);
    expect(on()).toEqual([]);
    expect(on(testNode("Image", "image", {}))).toEqual([]);
    expect(on(testNode("Image", "image", { caption: "The oven" }))).toHaveLength(1);
    expect(on(text({ text: "<p></p>" }))).toEqual([]);
    expect(on(testNode("Button", "button", { label: "Book" }))).toEqual([]);
    const title = { ...GRADIENT, title: "Fresh", text: "" };
    expect(decided(section(title, "TextSection"))).toHaveLength(1);
    expect(decided(section({ ...title, lookTitleColor: "accent" }, "TextSection"))).toEqual([]);
    // A Hero's words about its sign-up, which are kept while it shows its buttons instead.
    const hero = (under: string) =>
      decided(
        section({ ...GRADIENT, title: "", text: "", consent: "We write weekly", under }, "Hero"),
      );
    expect(hero("signup")).toHaveLength(1);
    expect(hero("buttons")).toEqual([]);
    // Straight on the section, and in a card.
    const card = (variant: string) =>
      decided(
        section({ ...GRADIENT, variant, title: "", text: "" }, "Features"),
        testNode("Feature", "feature", { title: "Bread", text: "" }),
      );
    expect(card("list")).toHaveLength(1);
    expect(card("cards")).toEqual([]);
  });

  it("is an Icon that follows it, as a drawing, and not one given a colour (#3009)", () => {
    const icon = (props: Props = {}) => testNode("Icon", "icon", props);
    const [found, ...more] = textsByColour([section(GRADIENT), icon()], facts);
    expect(more).toEqual([]);
    expect(found).toMatchObject({ how: "behind", use: { graphic: true, styles: [] } });
    expect(decided(section(), icon(GRADIENT))).toMatchObject([{ by: "icon lookGradientTo" }]);
    for (const color of ["default", "primary", "accent-300"]) {
      expect(decided(section(GRADIENT), icon({ color })), color).toEqual([]);
    }
  });

  it("is no Icon in Brand, on a page's surface in a coloured section or in a question's box (#3009)", () => {
    const icon = (props: Props = {}) => testNode("Icon", "icon", props);
    const around = section({ lookBackground: "neutral", lookColor: "[#ffffff]" });
    expect(decided(around, icon({ lookBackground: "base-100" }))).toEqual([]);
    expect(decided(around, icon({ lookBackground: "accent" }))).toHaveLength(1);
    const question = [testNode("Accordion", "faq", {}), testNode("AccordionItem", "q", {})];
    expect(decided(around, ...question, text())).toMatchObject([{ how: "inBox" }]);
    expect(decided(around, ...question, icon())).toEqual([]);
    // With the pointer on it alone, it's in the text's colour.
    const changes = { lookBackground: "base-100", lookHoverColor: "accent" };
    expect(decided(around, icon(changes))).toMatchObject([{ how: "hovered" }]);
  });

  it("doesn't look for the size of a text its caller has no use for", () => {
    const read: string[] = [];
    const watched = {
      ...facts,
      componentOf: (type: string) => {
        const { fields, ...component } = CATALOGUE[type] ?? { fields: {} };
        return Object.defineProperty({ ...component }, "fields", {
          get: () => {
            read.push(type);
            return fields;
          },
        });
      },
    };
    const nodes = [section(GRADIENT), text()];
    expect(textsByColour(nodes, watched, () => false)).toEqual([]);
    expect(read).toEqual([]);
    expect(textsByColour(nodes, watched, ({ how }) => how === "behind")).toHaveLength(1);
    expect(read).toContain("Text");
  });

  it("asks of a title what its size needs, and of other text beside it what that does", () => {
    const styles = (props: Props) =>
      textsByColour([section({ ...GRADIENT, ...props }, "TextSection")], facts)[0]?.use.styles;
    expect(styles({ title: "Fresh", text: "" })).toEqual(["h2"]);
    expect(styles({ title: "Fresh", text: "<p>Every day</p>" })).toEqual([]);
  });

  it("finds the text of every kind that writes one straight on what's round it", () => {
    const quiet = Object.entries(CATALOGUE).flatMap(([type, { place, fields }]) => {
      const words = Object.keys(fields).flatMap((name) =>
        TEXT_FIELDS[name] === undefined ? [] : [[name, "Fresh"] as const],
      );
      const made = testNode(type, "item", { ...Object.fromEntries(words), ...GRADIENT });
      const nodes = place === "section" ? [made] : [section(GRADIENT), made];
      return decided(...nodes).length === 0 ? [type] : [];
    });
    expect(quiet.sort()).toEqual(
      [
        // They hold others that do, or write nothing.
        "FooterColumn",
        "Section",
        "Spacer",
        "Columns",
        "Column",
        "List",
        "Carousel",
        "Tabs",
        "Accordion",
        "SocialLinks",
        "EmbedVideo",
        "EmbedMap",
        "Logo",
        "CustomCode",
        // On a button's fill, or in a box of its own.
        "Button",
        "BuyButton",
        "Form",
        "ContactButtons",
        "ShareButtons",
        "AccordionItem",
      ].sort(),
    );
  });
});
