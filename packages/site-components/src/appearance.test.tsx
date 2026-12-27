import type { NodeDoc } from "@webforge/model";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  APPEARANCE_FIELDS,
  APPEARANCE_FIELDS_WITHOUT_TEXT,
  appearanceBoxClasses,
  appearanceClassGroups,
  appearanceSubtitleClasses,
  appearanceTextClasses,
  DIALOG_ELEMENT_FIELDS,
  DIALOG_FIELDS,
  DIALOG_TITLE_FIELDS,
  SECTION_APPEARANCE_ORDER,
  whereOwnColour,
} from "./appearance.js";
import { siteLibrary } from "./catalogue/index.js";
import { fieldsHiddenBy } from "./component-def.js";
import { defineComponent, LOOK_TARGET } from "./define.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

const render = (nodes: NodeDoc[]) => renderNodesToHtml(nodes, siteLibrary, EDITOR_RENDER_CONTEXT);

/** Every section and element of the library, by type. */
const placed = (place: "section" | "element") =>
  Object.entries(siteLibrary.components)
    .filter(([, def]) => (def.place ?? "element") === place)
    .map(([type]) => type);

describe("the Appearance group (2.22, ST-1)", () => {
  it("is on every section and element, first in an element's Style tab, and on no child", () => {
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      const names = Object.keys(def.fields);
      // The Header and Footer are the page's layout, not sections placed on it.
      if (def.place === "layout") continue;
      if (def.place === "child") {
        expect(
          names.some((name) => name.startsWith("look")),
          type,
        ).toBe(false);
        continue;
      }
      // A section without a title of its own has no Text controls (2.22b).
      const group = Object.keys(
        def.place === "section" && !Object.hasOwn(def.fields, "lookSize")
          ? APPEARANCE_FIELDS_WITHOUT_TEXT
          : APPEARANCE_FIELDS,
      );
      if (def.place !== "section") {
        expect(names.slice(0, group.length), type).toEqual(group);
        continue;
      }
      // A section's own options first, then the group, its background and box before its text
      // (F23, #1180).
      const boxFirst = SECTION_APPEARANCE_ORDER.filter((name) => group.includes(name));
      const start = names.indexOf(boxFirst[0] ?? "");
      expect(names.slice(start, start + boxFirst.length), type).toEqual(boxFirst);
      expect(names.indexOf("contentWidth"), type).toBeLessThan(start);
    }
  });

  it("is tokens only, set per device, in its own group of the Style tab (ST-6, F-ED-4)", () => {
    for (const [name, field] of Object.entries(APPEARANCE_FIELDS)) {
      expect(["select", "toggle", "color"], name).toContain(field.kind);
      expect(field.group, name).toBe("style");
      // But a font, which doesn't change with the screen's size (3.22).
      expect("responsive" in field && field.responsive, name).toBe(name !== "lookFont");
      expect(field.optionGroup, name).toEqual({ id: "appearance", label: "Appearance" });
    }
  });

  it("draws nothing for the theme's look, and each choice as theme classes that win", () => {
    expect(appearanceTextClasses({})).toBe("");
    expect(appearanceBoxClasses({ lookColor: "default", lookShadow: "default" })).toBe("");
    // The colour field's *Theme's* choice draws no class either.
    expect(appearanceBoxClasses({ lookColor: "theme", lookBackground: "theme" })).toBe("");
    expect(
      appearanceTextClasses({
        lookSize: "h2",
        lookWeight: "bold",
        lookItalic: true,
        lookUnderline: true,
        lookCase: "uppercase",
        lookAlign: "centre",
      }),
    ).toBe("text-h2! font-bold! italic! underline! uppercase! text-center!");
    expect(
      appearanceBoxClasses({
        lookColor: "primary-700",
        lookBackground: "base-200",
        lookCorners: "large",
        lookBorder: "thin",
        lookBorderColor: "accent",
        lookShadow: "medium",
        lookOpacity: "75",
      }),
    ).toBe(
      "text-primary-700! bg-base-200! rounded-box! border! border-solid! border-accent! shadow-md! opacity-75!",
    );
    // Nothing but a token reaches a class.
    expect(appearanceBoxClasses({ lookColor: "red hidden", lookCorners: "huge" })).toBe("");
  });

  it("sets a value per device, mobile first", () => {
    expect(
      appearanceTextClasses({
        lookUnderline: { $responsive: { desktop: true, tablet: false, mobile: false } },
      }),
    ).toBe("lg:underline!");
    expect(
      appearanceTextClasses({ lookSize: { $responsive: { desktop: "h1", mobile: "h3" } } }),
    ).toBe("max-md:text-h3! md:text-h1!");
  });

  it("draws a device's choice across its own widths only: Theme's on another draws nothing there", () => {
    // Mobile set, Tablet and Desktop at the theme's look.
    expect(
      appearanceTextClasses({
        lookSize: { $responsive: { desktop: "default", tablet: "default", mobile: "small" } },
        lookUnderline: { $responsive: { desktop: false, tablet: false, mobile: true } },
      }),
    ).toBe("max-md:text-small! max-md:underline!");
    // And the reverse: Desktop set, the others at the theme's look.
    expect(
      appearanceBoxClasses({
        lookShadow: { $responsive: { desktop: "large", tablet: "default", mobile: "default" } },
      }),
    ).toBe("lg:shadow-lg!");
    // Tablet alone, and one value on every device.
    expect(
      appearanceBoxClasses({
        lookOpacity: { $responsive: { desktop: "default", tablet: "50", mobile: "default" } },
        lookCorners: { $responsive: { desktop: "full", tablet: "full", mobile: "full" } },
      }),
    ).toBe("rounded-full! md:max-lg:opacity-50!");
  });

  it("underlines a section's title, and no other title in it (the product owner's example)", () => {
    const html = render([
      {
        type: "Hero",
        props: { id: "hero", title: "Fresh bread", lookUnderline: true, lookShadow: "large" },
      },
      {
        type: "Section",
        props: {
          id: "band",
          lookUnderline: true,
          content: [{ type: "Features", props: { id: "inner" } }],
        },
      },
    ]);
    expect(html).toMatch(/<h1 class="font-heading text-h1 underline!">Fresh bread<\/h1>/);
    // The section's own frame takes the rest of the group.
    expect(html).toMatch(/<section class="site-hero [^"]* shadow-lg!"/);
  });

  it("sets an element's text or a section's title in the theme's Heading, Body or Accent font (3.22)", () => {
    expect(appearanceTextClasses({ lookFont: "default" })).toBe("");
    expect(appearanceTextClasses({ lookFont: "heading" })).toBe("font-heading!");
    expect(appearanceTextClasses({ lookFont: "body" })).toBe("font-sans!");
    expect(appearanceTextClasses({ lookFont: "accent", lookSize: "h3" })).toBe(
      "font-accent! text-h3!",
    );
    expect(appearanceTextClasses({ lookFont: "comic sans" })).toBe("");

    const html = render([
      { type: "Hero", props: { id: "hero", title: "Fresh bread", lookFont: "accent" } },
      { type: "Features", props: { id: "features", title: "Our cakes", lookFont: "body" } },
      {
        type: "Section",
        props: {
          id: "band",
          content: [
            { type: "Heading", props: { id: "h", text: "Opening hours", lookFont: "heading" } },
          ],
        },
      },
    ]);
    expect(html).toMatch(/<h1 class="font-heading text-h1 font-accent!">Fresh bread<\/h1>/);
    expect(html).toMatch(/<h2 class="[^"]*font-sans![^"]*">Our cakes<\/h2>/);
    // A section's title takes it, not the section's frame.
    expect(html).not.toMatch(/<section[^>]*font-(accent|sans)!/);
    expect(html).toMatch(/class="[^"]*font-heading![^"]*">Opening hours</);
  });

  /** An address for each embed element, which draws nothing without one. */
  const EMBED_ADDRESSES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    EmbedVideo: { address: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
    EmbedMap: { address: "1 High Street, Hightown" },
  };

  it("styles every element's own root, and keeps a section's title styling out of it", () => {
    const missed: string[] = [];
    for (const type of placed("element")) {
      const def = siteLibrary.components[type];
      // Each with its defaults, a photo and an embed's address, so it draws something: the embeds
      // drew nothing without one, which hid that their Appearance was dropped (#622).
      const props: NodeDoc["props"] = {
        ...def?.defaults,
        ...EMBED_ADDRESSES[type],
        id: "el",
        lookOpacity: "50",
      };
      for (const [name, field] of Object.entries(def?.fields ?? {})) {
        if (field.kind === "media") props[name] = { mediaId: "photo" };
      }
      const html = render([
        { type: "Section", props: { id: "band", lookUnderline: true, content: [{ type, props }] } },
      ]);
      // One that draws nothing by default (no image, profiles or address yet) has nothing to style.
      const inside = html.replace(
        /^<section[^>]*><div class="mx-auto[^"]*">|<\/div><\/section>$/g,
        "",
      );
      if (inside !== "" && !inside.includes("opacity-50!")) missed.push(type);
      expect(html.replace(/<section[^>]*>/, ""), type).not.toContain("underline!");
      // The mark that says where never reaches a page, whichever element sets it.
      expect(html, type).not.toContain(LOOK_TARGET);
    }
    expect(missed).toEqual([]);
  });

  it("styles a Button's button and an Icon's drawing, not the row that aligns them (2.22b)", () => {
    const html = render([
      {
        type: "Button",
        props: { id: "b", label: "Book", link: "about", lookBackground: "accent" },
      },
      { type: "Icon", props: { id: "i", icon: "star", lookOpacity: "50" } },
    ]);
    expect(html).toMatch(
      /<div class="site-button [^"!]*"><a class="btn [^"]* bg-accent! text-accent-content!"/,
    );
    expect(html).toMatch(/<div class="site-icon [^"!]*"><svg[^>]* class="[^"]*opacity-50!"/);
    // The mark that says where never reaches a page.
    expect(html).not.toContain("data-wf-look");
  });

  it("finds the marked part among several children, at any depth", () => {
    const card = defineComponent({
      label: "Card",
      icon: "star",
      fields: {},
      defaults: {},
      lookTarget: true,
      render: () => (
        <div>
          <h3>One</h3>
          <p>
            <span>Two</span>
            <b {...{ [LOOK_TARGET]: "" }}>Three</b>
          </p>
        </div>
      ),
    });
    const html = renderToStaticMarkup(
      card.render({
        id: "c",
        values: { lookShadow: "small" },
        slots: {},
        context: EDITOR_RENDER_CONTEXT,
      }),
    );
    expect(html).toBe(
      '<div><h3>One</h3><p><span>Two</span><b class="shadow-sm!">Three</b></p></div>',
    );
  });

  it("finds the mark on the root itself, and in a list mapped from data (2.22b)", () => {
    const draw = (render: () => ReactNode) =>
      renderToStaticMarkup(
        defineComponent({
          label: "Card",
          icon: "star",
          fields: {},
          defaults: {},
          lookTarget: true,
          render,
        }).render({
          id: "c",
          values: { lookShadow: "small" },
          slots: {},
          context: EDITOR_RENDER_CONTEXT,
        }),
      );
    expect(draw(() => <div {...{ [LOOK_TARGET]: "" }}>One</div>)).toBe(
      '<div class="shadow-sm!">One</div>',
    );
    expect(
      draw(() => (
        <ul>
          {["a", "b"].map((name) => (
            <li key={name} {...(name === "b" ? { [LOOK_TARGET]: "" } : {})}>
              {name}
            </li>
          ))}
        </ul>
      )),
    ).toBe('<ul><li>a</li><li class="shadow-sm!">b</li></ul>');
  });

  it("looks for a mark only in an element that says it has one", () => {
    const html = renderToStaticMarkup(
      defineComponent({
        label: "Card",
        icon: "star",
        fields: {},
        defaults: {},
        render: () => (
          <div>
            <b>One</b>
          </div>
        ),
      }).render({
        id: "c",
        values: { lookShadow: "small" },
        slots: {},
        context: EDITOR_RENDER_CONTEXT,
      }),
    );
    expect(html).toBe('<div class="shadow-sm!"><b>One</b></div>');
  });

  it("keeps an element's several children a list as they were, with no key warnings", () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      errors.push(args);
    });
    try {
      const card = defineComponent({
        label: "Card",
        icon: "star",
        fields: {},
        defaults: {},
        render: () => (
          <div>
            <h3>One</h3>
            <p>Two</p>
            <p>Three</p>
          </div>
        ),
      });
      const html = renderToStaticMarkup(
        card.render({
          id: "c",
          values: { lookShadow: "small" },
          slots: {},
          context: EDITOR_RENDER_CONTEXT,
        }),
      );
      expect(html).toBe('<div class="shadow-sm!"><h3>One</h3><p>Two</p><p>Three</p></div>');
    } finally {
      spy.mockRestore();
    }
    expect(errors).toEqual([]);
  });

  it("has Text controls on a section only if it draws a title in some layout (2.22b)", () => {
    for (const type of placed("section")) {
      const def = siteLibrary.components[type];
      if (def === undefined) continue;
      const layouts =
        def.fields.variant?.kind === "select" ? def.fields.variant.options.map((o) => o.value) : [];
      const titled = (layouts.length === 0 ? [undefined] : layouts).some((variant) => {
        const props: NodeDoc["props"] = { ...def.defaults, id: "s", lookUnderline: true };
        if (variant !== undefined) props.variant = variant;
        return render([{ type, props }]).includes("underline!");
      });
      expect(Object.hasOwn(def.fields, "lookUnderline"), type).toBe(titled);
    }
  });

  it("shows Border colour only while a border is drawn on some device (2.22b)", () => {
    const hero = siteLibrary.components.Hero;
    if (hero === undefined) throw new Error("No Hero");
    expect(fieldsHiddenBy(hero, {}).has("lookBorderColor")).toBe(true);
    expect(fieldsHiddenBy(hero, { lookBorder: "none" }).has("lookBorderColor")).toBe(true);
    expect(fieldsHiddenBy(hero, { lookBorder: "thin" }).has("lookBorderColor")).toBe(false);
    expect(
      fieldsHiddenBy(hero, {
        lookBorder: { $responsive: { desktop: "none", mobile: "thick" } },
      }).has("lookBorderColor"),
    ).toBe(false);
  });

  it("darkens a Button with a colour of its own when hovered, unless its hover row says otherwise (2.22b)", () => {
    const button = (props: Readonly<Record<string, unknown>>) =>
      render([{ type: "Button", props: { id: "b", label: "Book", link: "about", ...props } }]);
    expect(button({})).not.toContain("hover:brightness-90");
    expect(button({ lookBackground: "primary-300" })).toContain("hover:brightness-90");
    expect(
      button({ lookColor: { $responsive: { desktop: "theme", mobile: "accent" } } }),
    ).toContain("hover:brightness-90");
    expect(button({ lookBackground: "primary-300", hover: "lift" })).not.toContain(
      "hover:brightness-90",
    );
  });

  it("darkens a Button only on the devices its colour is set for (2.22b)", () => {
    expect(
      whereOwnColour(
        { lookBackground: { $responsive: { desktop: "theme", mobile: "accent" } } },
        " transition-[filter] hover:brightness-90",
      ),
    ).toBe(" max-md:transition-[filter] max-md:hover:brightness-90");
    expect(whereOwnColour({ lookColor: "primary" }, " hover:brightness-90")).toBe(
      " hover:brightness-90",
    );
    expect(whereOwnColour({ lookColor: "theme" }, " hover:brightness-90")).toBe("");
  });

  it("keeps an Outline Button with a colour of its own unfilled when hovered (2.22b)", () => {
    const outline = (props: Readonly<Record<string, unknown>>) =>
      render([
        {
          type: "Button",
          props: { id: "b", label: "Book", link: "about", style: "outline", ...props },
        },
      ]);
    expect(outline({})).not.toContain("--btn-bg");
    for (const look of [{ lookColor: "primary" }, { lookBackground: "accent" }]) {
      const html = outline(look);
      expect(html).toContain("hover:[--btn-bg:#0000]!");
      expect(html).toContain("hover:[--btn-fg:var(--btn-color)]!");
      expect(html).toContain("hover:brightness-90");
    }
    // A filled button with a colour of its own only darkens.
    expect(
      render([
        { type: "Button", props: { id: "b", label: "Book", link: "about", lookColor: "accent" } },
      ]),
    ).not.toContain("--btn-bg");
  });

  it("offers Underline when hovered only where there is text of its own (2.22b)", () => {
    const options = (type: string) => {
      const field = siteLibrary.components[type]?.fields.hover;
      return field?.kind === "select" ? field.options.map((option) => option.value) : [];
    };
    expect(options("Button")).toContain("underline");
    for (const type of ["Image", "Icon"]) {
      expect(options(type), type).not.toContain("underline");
      expect(options(type), type).toContain("darken");
    }
  });

  it("refuses an element that declares one of its fields itself", () => {
    expect(() =>
      defineComponent({
        label: "Card",
        icon: "star",
        fields: { lookShadow: { kind: "toggle", label: "Shadow" } },
        defaults: {},
        render: () => <div />,
      }),
    ).toThrow(`'Card' declares its own "lookShadow": every element has it`);
  });
});

describe("Style this ‹component›…'s deeper groups (3.13b, CT-2)", () => {
  const deeper = { ...DIALOG_FIELDS, ...DIALOG_ELEMENT_FIELDS, ...DIALOG_TITLE_FIELDS };

  it("is in the dialog only, set per device, in its groups; an element's padding in the Style tab too", () => {
    for (const [name, field] of Object.entries({ ...DIALOG_FIELDS, ...DIALOG_TITLE_FIELDS })) {
      expect(field, name).toMatchObject({ group: "style", inDialog: true, responsive: true });
      expect(field.optionGroup.id, name).toMatch(/^style[A-Z]/);
    }
    // CT-5: the Style tab's Appearance group, and the dialog's Spacing group (its arrangement).
    expect(DIALOG_ELEMENT_FIELDS.lookPadding).toMatchObject({ group: "style", responsive: true });
    expect(DIALOG_ELEMENT_FIELDS.lookPadding.optionGroup.id).toBe("appearance");
    // On every element, with its spacing; on every section, with the Title group if it's titled.
    const card = siteLibrary.components.Button;
    expect(Object.keys(card?.fields ?? {})).toEqual(
      expect.arrayContaining([
        ...Object.keys(DIALOG_FIELDS),
        ...Object.keys(DIALOG_ELEMENT_FIELDS),
      ]),
    );
    const hero = siteLibrary.components.Hero;
    expect(Object.keys(hero?.fields ?? {})).toEqual(
      expect.arrayContaining([...Object.keys(DIALOG_FIELDS), ...Object.keys(DIALOG_TITLE_FIELDS)]),
    );
    expect(siteLibrary.components.Section?.fields.lookTitleColor).toBeUndefined();
  });

  it("draws nothing while nothing is set, so exports stay as they were", () => {
    const unset = Object.fromEntries(Object.keys(deeper).map((name) => [name, "default"]));
    expect(appearanceBoxClasses({ ...unset, lookShadowInner: false })).toBe("");
    expect(appearanceTextClasses(unset)).toBe("");
    expect(appearanceSubtitleClasses(unset)).toBe("");
  });

  it("draws a gradient between two theme colours, only with its direction (CT-4)", () => {
    const gradient = {
      lookGradientDirection: "toBottomRight",
      lookGradientFrom: "primary",
      lookGradientTo: "secondary-300",
    };

    expect(appearanceBoxClasses(gradient)).toBe("bg-linear-to-br! from-primary! to-secondary-300!");
    expect(appearanceBoxClasses({ ...gradient, lookGradientDirection: "default" })).toBe("");
  });

  it("draws an end without a colour with its default, Brand to Accent (CT-10)", () => {
    // A direction alone, as an older site, a pasted look or an AI app's edit may have.
    expect(appearanceBoxClasses({ lookGradientDirection: "toRight" })).toBe(
      "bg-linear-to-r! from-primary! to-secondary!",
    );
    // Theme's, from before CT-10, is no colour of the end's own.
    expect(
      appearanceBoxClasses({
        lookGradientDirection: "toBottom",
        lookGradientFrom: "accent",
        lookGradientTo: "theme",
      }),
    ).toBe("bg-linear-to-b! from-accent! to-secondary!");
    // Per device: Mobile's end has no colour of its own, Desktop's has.
    expect(
      appearanceBoxClasses({
        lookGradientDirection: "toBottom",
        lookGradientTo: { $responsive: { desktop: "neutral", mobile: "theme" } },
      }),
    ).toBe("bg-linear-to-b! from-primary! max-md:to-secondary! md:to-neutral!");
  });

  it("exports a direction alone as Brand to Accent, as the canvas draws it (CT-10)", () => {
    const html = render([
      { type: "Hero", props: { id: "hero", lookGradientDirection: "toBottomRight" } },
    ]);
    expect(html).toMatch(/class="site-hero [^"]*bg-linear-to-br! from-primary! to-secondary!/);
  });

  it("offers the ends without Theme's, shown as their default while unset (CT-10)", () => {
    for (const end of [DIALOG_FIELDS.lookGradientFrom, DIALOG_FIELDS.lookGradientTo]) {
      expect(end.options.map((option) => option.value)).not.toContain("theme");
    }
    expect(DIALOG_FIELDS.lookGradientFrom.unset).toBe("primary");
    expect(DIALOG_FIELDS.lookGradientTo.unset).toBe("secondary");
  });

  it("gives a direction the colours it has none of, on its device's values (CT-10)", () => {
    const partners = DIALOG_FIELDS.lookGradientDirection.partners;

    expect(partners("toRight", {})).toEqual({
      lookGradientFrom: "primary",
      lookGradientTo: "secondary",
    });
    // A colour chosen before is kept; Theme's is none.
    expect(partners("toRight", { lookGradientFrom: "neutral", lookGradientTo: "theme" })).toEqual({
      lookGradientTo: "secondary",
    });
    expect(partners("toRight", { lookGradientFrom: "accent", lookGradientTo: "base-200" })).toEqual(
      {},
    );
    // None turns it off and leaves the colours as they are.
    expect(partners("default", {})).toEqual({});
  });

  it("shows the colour rows only while the gradient has a direction on some device (CT-10)", () => {
    const hero = siteLibrary.components.Hero;
    if (hero === undefined) throw new Error("no Hero");
    const hidden = (values: Record<string, unknown>) =>
      fieldsHiddenBy(hero, { ...hero.defaults, ...values });

    expect(hidden({})).toContain("lookGradientFrom");
    expect(hidden({ lookGradientDirection: "default", lookGradientTo: "accent" })).toContain(
      "lookGradientTo",
    );
    const mobileOnly = {
      lookGradientDirection: { $responsive: { desktop: "default", mobile: "toBottom" } },
    };
    expect(hidden(mobileOnly)).not.toContain("lookGradientFrom");
    expect(hidden(mobileOnly)).not.toContain("lookGradientTo");
  });

  it("draws a border on one side, its line solid unless set, and each corner of its own", () => {
    expect(appearanceBoxClasses({ lookBorderBottom: "thick" })).toBe("border-b-2! border-solid!");
    // A side taken away has no line to draw.
    expect(appearanceBoxClasses({ lookBorderTop: "none" })).toBe("border-t-0!");
    expect(appearanceBoxClasses({ lookBorderLeft: "thin", lookBorderStyle: "dashed" })).toBe(
      "border-l! border-dashed!",
    );
    // A dashed line all round: the basics' width without its solid line.
    expect(appearanceBoxClasses({ lookBorder: "thin", lookBorderStyle: "dotted" })).toBe(
      "border! border-dotted!",
    );
    expect(
      appearanceBoxClasses({ lookCornerTopLeft: "large", lookCornerBottomRight: "none" }),
    ).toBe("rounded-tl-box! rounded-br-none!");
  });

  it("draws the inner shadow on each device from that device's toggle and strength (#2281)", () => {
    // On for Desktop only, at one strength: Desktop's inner, the others' outer. A toggle read as one
    // value drew the outer shadow everywhere.
    expect(
      appearanceBoxClasses({
        lookShadow: "large",
        lookShadowInner: { $responsive: { desktop: true, tablet: false, mobile: false } },
      }),
    ).toBe("max-lg:shadow-lg! lg:inset-shadow-sm!");
    // The strength per device, the toggle on everywhere: each device's own inner shadow.
    expect(
      appearanceBoxClasses({
        lookShadow: { $responsive: { desktop: "large", mobile: "small" } },
        lookShadowInner: true,
      }),
    ).toBe("max-md:inset-shadow-2xs! md:inset-shadow-sm!");
    // On where the strength is None: no shadow there, inner or outer.
    expect(
      appearanceBoxClasses({
        lookShadow: { $responsive: { desktop: "large", mobile: "none" } },
        lookShadowInner: { $responsive: { desktop: true, mobile: true } },
      }),
    ).toBe("max-md:inset-shadow-none! md:inset-shadow-sm!");
    // Both per device, the toggle off on Tablet: its outer shadow at its own strength.
    expect(
      appearanceBoxClasses({
        lookShadow: { $responsive: { desktop: "large", tablet: "medium", mobile: "small" } },
        lookShadowInner: { $responsive: { desktop: true, tablet: false, mobile: true } },
      }),
    ).toBe("max-md:inset-shadow-2xs! md:max-lg:shadow-md! lg:inset-shadow-sm!");
    // The toggle per device with no strength set: the inner Medium where it's on.
    expect(
      appearanceBoxClasses({ lookShadowInner: { $responsive: { desktop: true, mobile: false } } }),
    ).toBe("md:inset-shadow-xs!");
  });

  it("draws an inner shadow at its strength, padding as spacing tokens, and a colour when hovered", () => {
    expect(appearanceBoxClasses({ lookShadow: "medium", lookShadowInner: true })).toBe(
      "inset-shadow-xs!",
    );
    expect(appearanceBoxClasses({ lookShadow: "medium" })).toBe("shadow-md!");
    // At the theme's strength, the toggle still draws one: the medium.
    expect(appearanceBoxClasses({ lookShadowInner: true })).toBe("inset-shadow-xs!");
    expect(
      appearanceBoxClasses({
        lookPadding: { $responsive: { desktop: "l", mobile: "s" } },
      }),
    ).toBe("max-md:p-2! md:p-6!");
    expect(appearanceBoxClasses({ lookHoverColor: "accent-200" })).toBe("hover:bg-accent-200!");
    // Over a gradient, the colour takes its place.
    expect(
      appearanceBoxClasses({
        lookGradientDirection: "toRight",
        lookGradientFrom: "primary",
        lookGradientTo: "accent",
        lookHoverColor: "neutral",
      }),
    ).toBe("bg-linear-to-r! from-primary! to-accent! hover:bg-neutral! hover:bg-none!");
  });

  it("colours a section's title, and styles its subtitle (a Hero's lead) apart from it", () => {
    const html = render([
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Rosa's",
          text: "Fresh every morning",
          lookTitleColor: "primary",
          lookSubtitleSize: "h5",
          lookSubtitleColor: "accent",
        },
      },
    ]);

    expect(html).toMatch(/<h1 class="[^"]*text-primary![^"]*">Rosa&#x27;s<\/h1>/);
    expect(html).toMatch(
      /<p class="py-6 text-body text-h5! text-accent!">Fresh every morning<\/p>/,
    );
  });

  it("styles every titled section's intro as its subtitle, a Features' too", () => {
    const html = render([
      {
        type: "Features",
        props: {
          id: "f",
          title: "Why us",
          text: "<p>Three reasons</p>",
          lookSubtitleCase: "uppercase",
        },
      },
    ]);

    // Its rich text in its wrapper, as every rich text field is drawn.
    expect(html).toMatch(
      /<div class="mt-4 uppercase! text-body[^"]*"><div class="contents"><p>Three reasons<\/p>/,
    );
  });

  it("lists each field's classes by the control that set them (3.14's CSS tab)", () => {
    expect(
      appearanceClassGroups({
        lookSize: "h3",
        lookSubtitleCase: "uppercase",
        lookBackground: "base-200",
        lookCornerTopRight: "full",
        lookOpacity: "default",
      }),
    ).toEqual([
      { field: "lookSize", classes: "text-h3!" },
      { field: "lookSubtitleCase", classes: "uppercase!" },
      { field: "lookBackground", classes: "bg-base-200!" },
      { field: "lookCornerTopRight", classes: "rounded-tr-full!" },
    ]);
  });
});
