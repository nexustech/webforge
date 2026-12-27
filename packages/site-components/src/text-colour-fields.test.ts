import { describe, expect, it } from "vitest";
import { DIALOG_TITLE_FIELDS } from "./appearance.js";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE, colourUseOf } from "./catalogue-data.js";
import { fieldsHiddenBy } from "./component-def.js";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import { COLOUR_FIELDS, isGroundField } from "./text-colour-fields.js";

describe("COLOUR_FIELDS (#2945)", () => {
  it("has every colour field of the library and no other, so a new one says what it colours", () => {
    const found = new Set<string>();
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind === "color") found.add(name);
        if (field.kind !== "list") continue;
        // A list item's colour would be found as `items.2.color`, which nothing measures yet.
        const inItems = Object.entries(field.fields).filter(([, item]) => item.kind === "color");
        expect(inItems, `${type}'s ${name}`).toEqual([]);
      }
    }
    expect([...found].sort()).toEqual(Object.keys(COLOUR_FIELDS).sort());
  });

  it("agrees with what each field draws, on every kind: a ground is a background or a gradient (#2946)", () => {
    // The theme draws one of the person's colours as chosen in these classes, and fitted in others.
    const GROUND = /^(bg|from|to)-/;
    const drawn = new Set<string>();
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      const colours = Object.entries(def.fields).filter(([, field]) => field.kind === "color");
      for (const [name] of colours) {
        const html = renderComponent(type, {
          title: "Our story",
          lookBorder: "thin",
          lookGradientDirection: "toRight",
          [name]: "own-sky",
        });
        for (const [, utility = ""] of html.matchAll(/[\s":]((?:[a-z]+-)+)own-sky\b/g)) {
          drawn.add(name);
          expect(GROUND.test(utility), `${type}'s ${name}: ${utility}own-sky`).toBe(
            isGroundField(name),
          );
        }
      }
    }
    // Each was drawn by some kind, so none is passed by drawing nothing.
    expect([...drawn].sort()).toEqual(Object.keys(COLOUR_FIELDS).sort());
  });
});

describe("colourUseOf (#2945)", () => {
  const use = (type: string, field: string, values: Readonly<Record<string, unknown>> = {}) =>
    colourUseOf(CATALOGUE[type], field, values);

  it("is nothing for a background's, a gradient's or a border's colour, on text or a drawing", () => {
    for (const type of ["TextSection", "Heading", "Icon"]) {
      for (const field of [
        "lookBackground",
        "lookGradientFrom",
        "lookGradientTo",
        "lookBorderColor",
        "lookHoverColor",
      ]) {
        expect(use(type, field), `${type} ${field}`).toBeUndefined();
      }
    }
    // A name an object has, and one of no field.
    expect(use("Heading", "constructor")).toBeUndefined();
    expect(use("Heading", "text")).toBeUndefined();
  });

  it("is an element's text in its own style, or its drawing", () => {
    expect(use("Heading", "color", { size: "large" })).toEqual({ graphic: false, styles: ["h1"] });
    expect(
      use("Heading", "color", { size: { $responsive: { desktop: "large", mobile: "small" } } }),
    ).toEqual({ graphic: false, styles: ["h1", "h3"] });
    expect(use("Text", "lookColor")).toEqual({ graphic: false, styles: ["body"] });
    expect(use("Icon", "color")).toEqual({ graphic: true, styles: [] });
    // A kind not known, as a field drawn on its own has: text of any size.
    expect(colourUseOf(undefined, "lookColor", {})).toEqual({ graphic: false, styles: [] });
  });

  it("is a section's title and subtitle in the size it draws them, or the one it's given", () => {
    expect(use("TextSection", "lookTitleColor")?.styles).toEqual(["h2"]);
    expect(use("TextSection", "lookTitleColor", { lookSize: "body" })?.styles).toEqual(["body"]);
    expect(use("TextSection", "lookSubtitleColor")?.styles).toEqual(["body"]);
    expect(
      use("TextSection", "lookSubtitleColor", {
        lookSubtitleSize: { $responsive: { desktop: "h3", mobile: "default" } },
      })?.styles,
    ).toEqual(["h3", "body"]);
  });

  // The subtitle's settings are offered by the same walk's rule (#2947): all five while the section
  // draws a subtitle, none while it doesn't, with its switch on or off.
  it("agrees with every section drawn, in each layout: its title's style, and its subtitle if any", () => {
    const settings = Object.keys(DIALOG_TITLE_FIELDS).filter((name) => name !== "lookTitleColor");
    expect(settings).toHaveLength(5);
    const TITLE = "text-primary-950!";
    const SUBTITLE = "text-secondary-950!";
    let subtitled = 0;
    let switched = 0;
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      if (!Object.hasOwn(def.fields, "lookTitleColor")) continue;
      const variant = def.fields.variant;
      const layouts =
        variant?.kind === "select" ? variant.options.map((option) => option.value) : [undefined];
      const hasSwitch = def.fields.showText?.kind === "toggle";
      if (hasSwitch) switched += 1;
      const drawings = layouts.flatMap((layout) =>
        (hasSwitch ? [false, true] : [undefined]).map((showText) => ({ layout, showText })),
      );
      for (const { layout, showText } of drawings) {
        const props = {
          ...structuredClone(def.defaults),
          ...(layout === undefined ? {} : { variant: layout }),
          ...(showText === undefined ? {} : { showText }),
          id: "section",
          title: "Our story",
          lookTitleColor: "primary-950",
          lookSubtitleColor: "secondary-950",
        };
        const html = renderNodesToHtml([{ type, props }], siteLibrary, EDITOR_RENDER_CONTEXT);
        const name = `${type} ${layout ?? ""} ${showText ?? ""}`;
        // Its title, marked with the colour, is in the style its colour is held to.
        const title = new RegExp(`class="font-heading text-(h\\d) ${TITLE}`).exec(html)?.[1];
        expect([title], `${name}'s title`).toEqual(use(type, "lookTitleColor", props)?.styles);
        // A section that gains a subtitle, or draws one it doesn't say, fails here.
        expect(use(type, "lookSubtitleColor", props) !== undefined, `${name}'s subtitle`).toBe(
          html.includes(SUBTITLE),
        );
        const hidden = fieldsHiddenBy(def, props);
        expect(
          settings.filter((setting) => !hidden.has(setting)),
          `${name}'s subtitle settings`,
        ).toEqual(html.includes(SUBTITLE) ? settings : []);
      }
      if (def.subtitleField !== undefined) subtitled += 1;
    }
    expect(subtitled).toBeGreaterThan(10);
    expect(switched).toBeGreaterThan(0);
  });
});
