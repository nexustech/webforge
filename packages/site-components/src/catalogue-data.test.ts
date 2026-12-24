import { isStoredComponentType, siteDocSchema } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { APPEARANCE_TEXT_FIELD_NAMES } from "./appearance.js";
import { BACKGROUND_FIELD_NAMES } from "./background.js";
import { siteLibrary } from "./catalogue/index.js";
import {
  APPEARANCE_TEXT_FIELDS,
  CATALOGUE,
  catalogueFileSchema,
  catalogueSchema,
  drawsPictureBehind,
  fieldValueSchema,
  hiddenFieldsOf,
  hideableFieldsOf,
} from "./catalogue-data.js";
import { catalogueFileOf } from "./catalogue-of.js";
import { ENTRANCE_FIELD_NAMES } from "./motion.js";

describe("the catalogue as data (4.8)", () => {
  it("is the library's: after changing a component, run `pnpm catalogue-data`", async () => {
    const data = catalogueFileOf(siteLibrary);
    expect(catalogueFileSchema.safeParse(data).success).toBe(true);
    await expect(`${JSON.stringify(data, null, 2)}\n`).toMatchFileSnapshot("catalogue-data.json");
  });

  it("has no type a site's own component could have, `custom:<id>` (C1, ADR 0028 point 6)", () => {
    const types = [...Object.keys(siteLibrary.components), ...Object.keys(CATALOGUE)];
    expect(types.length).toBeGreaterThan(0);
    expect(types.filter(isStoredComponentType)).toEqual([]);
  });

  it("gives no field a name a site's own component may take: every section's and element's are refused (C1)", () => {
    const defs = Object.values(siteLibrary.components);
    /** The names every component of `place` has. */
    const sharedBy = (place: string) => {
      const sets = defs
        .filter((def) => (def.place ?? "element") === place)
        .map((def) => new Set(Object.keys(def.fields)));
      return [...(sets[0] ?? [])].filter((name) => sets.every((names) => names.has(name)));
    };
    const names = new Set([
      ...sharedBy("section"),
      ...sharedBy("element"),
      // A section's background and entrance, which most have, and a layout's.
      ...BACKGROUND_FIELD_NAMES,
      ...ENTRANCE_FIELD_NAMES,
      "variant",
    ]);
    expect(names.size).toBeGreaterThan(10);
    const ownComponent = (name: string) => ({
      own0000000000000: {
        id: "own0000000000000",
        type: "custom:own0000000000000",
        source: "",
        descriptor: {
          label: "Own",
          place: "element",
          fields: { [name]: { kind: "text", label: "Text" } },
          defaults: {},
        },
        contract: 1,
        kept: false,
      },
    });
    expect(
      siteDocSchema.safeParse(testSite([], { components: ownComponent("caption") })).success,
    ).toBe(true);
    const taken = [...names].filter(
      (name) => siteDocSchema.safeParse(testSite([], { components: ownComponent(name) })).success,
    );
    expect(taken).toEqual([]);
  });

  it("puts the Appearance group back in each component, as the library has it (2.22b)", () => {
    expect(APPEARANCE_TEXT_FIELDS).toEqual(APPEARANCE_TEXT_FIELD_NAMES);
    const library = JSON.parse(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(siteLibrary.components).map(([type, def]) => [
            type,
            Object.keys(def.fields),
          ]),
        ),
      ),
    ) as Record<string, string[]>;
    for (const [type, component] of Object.entries(CATALOGUE)) {
      expect(Object.keys(component.fields), type).toEqual(library[type]);
    }
    expect(catalogueSchema.safeParse(CATALOGUE).success).toBe(true);
    // A command can set the group on a Hero, and not something it doesn't offer.
    const underline = CATALOGUE.Hero?.fields.lookUnderline;
    if (underline === undefined) throw new Error("No Hero underline");
    expect(fieldValueSchema(underline).safeParse(true).success).toBe(true);
    expect(fieldValueSchema(underline).safeParse("yes").success).toBe(false);
    expect(CATALOGUE.Section?.fields.lookUnderline).toBeUndefined();
  });

  it("names a text field of its own component as each button's label (#1256)", () => {
    const buttons = Object.entries(CATALOGUE).flatMap(([type, component]) =>
      Object.entries(component.fields).flatMap(([name, field]) =>
        field.kind === "link" && field.button !== undefined
          ? [{ type, name, label: component.fields[field.button]?.kind }]
          : [],
      ),
    );

    expect(buttons.map(({ type, name }) => `${type}.${name}`).sort()).toEqual([
      "Button.link",
      "CallToAction.buttonLink",
      "Header.buttonLink",
      "Hero.buttonLink",
      "Hero.secondButtonLink",
      "PricingPlan.link",
    ]);
    for (const { label } of buttons) expect(label).toBe("text");
  });

  it("checks a field's value by its kind", () => {
    const hero = CATALOGUE.Hero;
    if (hero === undefined) throw new Error("No Hero");
    const field = (name: string) => {
      const found = hero.fields[name];
      if (found === undefined) throw new Error(`No ${name}`);
      return fieldValueSchema(found);
    };
    expect(field("title").safeParse("Fresh bread").success).toBe(true);
    expect(field("title").safeParse(3).success).toBe(false);
    expect(field("variant").safeParse("split").success).toBe(true);
    expect(field("variant").safeParse("sideways").success).toBe(false);
    expect(
      field("buttonLink").safeParse({ kind: "url", href: "https://example.com" }).success,
    ).toBe(true);
    expect(
      field("buttonLink").safeParse({ kind: "url", href: "javascript:alert(1)" }).success,
    ).toBe(false);
  });

  it("knows each field that can be hidden, so Site Check works out only those (#670)", () => {
    const image = { mediaId: "loaves" };
    for (const [type, component] of Object.entries(CATALOGUE)) {
      const hideable = hideableFieldsOf(component);
      // Each layout, with nothing else set, and with what reveals the fields hidden by values.
      const layouts = [undefined, ...Object.keys(component.variantHides ?? {})];
      for (const variant of layouts) {
        for (const extra of [{}, { lookBorder: "thin", backgroundImage: image }]) {
          const values = { ...component.defaults, ...extra, variant };
          for (const name of hiddenFieldsOf(component, values)) {
            expect(hideable.has(name), `${type}.${name}`).toBe(true);
          }
        }
      }
    }
    // A section's overlay is hideable; a Heading's colour never is.
    expect(hideableFieldsOf(CATALOGUE.Section ?? { fields: {} }).has("overlay")).toBe(true);
    expect(hideableFieldsOf(CATALOGUE.Heading ?? { fields: {} }).has("color")).toBe(false);
  });

  it("marks the components whose colour colours a drawing: graphics need 3:1 (#670)", () => {
    const graphic = Object.entries(CATALOGUE)
      .filter(([, component]) => component.graphic === true)
      .map(([type]) => type);
    expect(graphic.sort()).toEqual(["Icon", "SocialLinks"]);
  });

  it("knows which pictures are drawn behind the content: a background image, a Hero's (#670)", () => {
    const image = { mediaId: "loaves" };
    for (const [type, component] of Object.entries(CATALOGUE)) {
      // Every section with a background image draws it behind its content, once one is placed.
      if (!Object.hasOwn(component.fields, "backgroundImage")) continue;
      expect(drawsPictureBehind(component, { backgroundImage: image }), type).toBe(true);
      expect(drawsPictureBehind(component, {}), type).toBe(false);
    }
    const hero = CATALOGUE.Hero;
    if (hero === undefined) throw new Error("No Hero");
    expect(drawsPictureBehind(hero, { variant: "background", image })).toBe(true);
    expect(drawsPictureBehind(hero, { variant: "split", image })).toBe(false);
    // Its first layout, split, when none is stored; and no picture without an image.
    expect(drawsPictureBehind(hero, { image })).toBe(false);
    expect(drawsPictureBehind(hero, { variant: "background" })).toBe(false);
    expect(drawsPictureBehind(CATALOGUE.Text ?? {}, { image })).toBe(false);
  });

  it("never lets Custom Code be set", () => {
    const code = Object.values(CATALOGUE).flatMap((component) =>
      Object.values(component.fields).filter((field) => field.kind === "code"),
    );
    expect(code.length).toBeGreaterThan(0);
    for (const field of code)
      expect(fieldValueSchema(field).safeParse("<p></p>").success).toBe(false);
  });
});
