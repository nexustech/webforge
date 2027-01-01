import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { DIALOG_FIELDS, DIALOG_TITLE_FIELDS, SECTION_APPEARANCE_ORDER } from "./appearance.js";
import { siteLibrary } from "./catalogue/index.js";
import { fieldsHiddenBy } from "./component-def.js";
import { defineComponent } from "./define.js";
import { COLORS_FIELD, defineSection, PADDING_FIELD } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import type { RenderContext } from "./schema.js";
import {
  BODY_TEXT_CLASSES,
  BUTTON_CLASSES,
  LEAD_TEXT_CLASSES,
  RICH_TEXT_LIST_CLASSES,
  TITLE_CLASSES,
} from "./typography.js";

// The section frame and the typography and button primitives (2.19).

const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  navigation: [
    { label: "Home", href: "index.html", current: true },
    {
      label: "Visit us",
      current: false,
      children: [{ label: "Find us", href: "about.html", current: false }],
    },
    { label: "Book now", href: "about.html", current: false, button: true },
  ],
  image: () => ({
    sources: [],
    src: "assets/img/photo-640.jpg",
    fallback: { type: "image/jpeg", srcset: "assets/img/photo-640.jpg 640w" },
    width: 640,
    height: 480,
    alt: "A photo",
  }),
};

/** Every component of the catalogue in each of its layouts, its fields filled and slots used. */
function everything(): string {
  const nodes: NodeDoc[] = [];
  let next = 0;
  const filled = (type: string, depth = 0): NodeDoc[] => {
    const def = siteLibrary.components[type];
    if (def === undefined) return [];
    const variants = def.fields.variant?.kind === "select" ? def.fields.variant.options : [];
    return (variants.length === 0 ? [undefined] : variants.map((option) => option.value)).map(
      (variant) => {
        const props: NodeDoc["props"] = { id: `n${next++}` };
        if (variant !== undefined) props.variant = variant;
        for (const [name, field] of Object.entries(def.fields)) {
          // The Appearance group adds classes of its own on purpose (2.22): its tests are below.
          if (name.startsWith("look")) continue;
          if (field.kind === "media") props[name] = { mediaId: "photo" };
          if (field.kind === "link") props[name] = "about";
          if (field.kind === "toggle") props[name] = true;
          if (field.kind === "slot" && depth === 0) {
            const types = field.allow ?? ["Heading", "Text"];
            props[name] = types.flatMap((child) => filled(child, depth + 1).slice(0, 1));
          }
        }
        return { type, props };
      },
    );
  };
  for (const type of Object.keys(siteLibrary.components)) nodes.push(...filled(type));
  return renderNodesToHtml(nodes, siteLibrary, context);
}

/** The class attributes of `html`'s tags named by `tag` (any tag if not given). */
function classesOf(html: string, tag = "[a-z0-9]+"): string[] {
  return [...html.matchAll(new RegExp(`<(?:${tag})\\b[^>]*\\bclass="([^"]*)"`, "g"))].map(
    // As written in the code: the HTML escapes `&` in `[&_a]:underline`.
    (match) => (match[1] ?? "").replaceAll("&amp;", "&"),
  );
}

describe("the section frame (2.19)", () => {
  it("frames every section in the catalogue", () => {
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      if (def.place === "section") expect(def.framed, type).toBe(true);
    }
  });

  it("refuses a section defined without its frame", () => {
    expect(() =>
      defineComponent({
        label: "Band",
        icon: "star",
        place: "section",
        fields: { padding: PADDING_FIELD },
        defaults: {},
        render: () => null,
      }),
    ).toThrow("'Band' is a section: define it with defineSection");
  });

  it("refuses a section that declares its own padding or margin", () => {
    expect(() =>
      defineSection({
        label: "Band",
        icon: "star",
        name: "band",
        // @ts-expect-error: the frame adds the padding.
        fields: { padding: PADDING_FIELD },
        defaults: { contentWidth: "wide" },
        render: () => null,
      }),
    ).toThrow(`'Band' declares its own "padding": defineSection adds it`);
  });

  it("puts a slot's class on an element of its own that holds its elements", () => {
    const strip = defineSection({
      label: "Strip",
      icon: "star",
      name: "strip",
      fields: { items: { kind: "slot", label: "Items", allow: ["Text"] } },
      defaults: { contentWidth: "wide", items: [] },
      render: ({ slots }) => <slots.items className="grid grid-cols-3" />,
    });
    const library = { components: { ...siteLibrary.components, Strip: strip } };
    const text = (id: string): NodeDoc => ({ type: "Text", props: { id, text: "<p>a</p>" } });

    const html = renderNodesToHtml(
      [{ type: "Strip", props: { id: "s", items: [text("t1"), text("t2")] } }],
      library,
      EDITOR_RENDER_CONTEXT,
    );

    // As Puck's drop zone holds them on the canvas, so the grid lays them out alike in both.
    expect(html).toMatch(
      /^<section class="site-strip bg-base-100 px-4 py-16"><div class="grid grid-cols-3"><div class="site-text/,
    );
    expect(html.match(/class="site-text/g)).toHaveLength(2);
  });

  it("draws the frame around the inside, with its padding and margin and its attributes", () => {
    const band = defineSection({
      label: "Band",
      icon: "star",
      name: "band",
      fields: {},
      defaults: { contentWidth: "wide" },
      frame: () => "bg-base-200",
      frameAttributes: () => ({ "data-band": "" }),
      render: () => <p>Inside</p>,
    });
    const html = renderNodesToHtml(
      [{ type: "Band", props: { id: "b", margin: { top: "s" } } }],
      { components: { Band: band } },
      EDITOR_RENDER_CONTEXT,
    );

    // Its background image, its options, then the Appearance group with its background and box
    // before its text (F23, #1180), then Spacing.
    expect(Object.keys(band.fields)).toEqual([
      "backgroundImage",
      "contentWidth",
      "colors",
      "overlay",
      "overlayColor",
      ...SECTION_APPEARANCE_ORDER,
      ...Object.keys(DIALOG_FIELDS),
      ...Object.keys(DIALOG_TITLE_FIELDS),
      "padding",
      "margin",
      "entrance",
      "entranceDelay",
    ]);
    expect(html).toBe(
      '<section class="site-band bg-base-200 px-4 py-16 mt-4" data-band=""><p>Inside</p></section>',
    );
  });

  it("gives a section without a frame of its own the page's background, and one set empty none (#1997)", () => {
    const spec = {
      label: "Band",
      icon: "star",
      name: "band",
      fields: {},
      defaults: { contentWidth: "wide" },
      render: () => <p>Inside</p>,
    } as const;
    const drawn = (band: ReturnType<typeof defineSection>) =>
      renderNodesToHtml(
        [{ type: "Band", props: { id: "b" } }],
        { components: { Band: band } },
        EDITOR_RENDER_CONTEXT,
      );
    const plain = defineSection(spec);
    const bare = defineSection({ ...spec, frame: () => "" });

    expect(drawn(plain)).toBe(
      '<section class="site-band bg-base-100 px-4 py-16"><p>Inside</p></section>',
    );
    expect(drawn(bare)).toBe('<section class="site-band px-4 py-16"><p>Inside</p></section>');
    // What Site Check's contrast and the colour field read a section's background by.
    expect(plain.sectionGround?.({})).toBe("base-100");
    expect(bare.sectionGround?.({})).toBeUndefined();
  });

  it("hides a section's frame and layout in a Footer column, where it draws its column form (#1334)", () => {
    const spec = {
      label: "Band",
      icon: "star",
      name: "band",
      fields: { title: { kind: "text", label: "Title" } },
      variants: [
        { label: "Left", value: "left" },
        { label: "Centred", value: "centred" },
      ],
      defaults: { contentWidth: "wide", title: "Hi" },
      render: () => <p>Inside</p>,
    } as const;
    const band = defineSection({ ...spec, column: () => <p>In a column</p> });
    const values = { ...band.defaults };
    const inColumn = fieldsHiddenBy(band, values, {
      menuLinksToSections: false,
      parent: { type: "FooterColumn", values: {} },
    });

    // Every field the frame adds, and its layout: its own fields stay.
    const frame = Object.keys(band.fields).filter((name) => name !== "title");
    expect(frame).toContain("variant");
    expect([...inColumn].sort()).toEqual(frame.sort());
    // Anywhere else, as on a page or in a Section, they show, but for those its values hide (a
    // border's colour with no border).
    const onPage = [...fieldsHiddenBy(band, values)];
    expect(onPage).not.toContain("padding");
    expect(onPage).not.toContain("variant");
    const inSection = { menuLinksToSections: false, parent: { type: "Section", values: {} } };
    expect([...fieldsHiddenBy(band, values, inSection)]).toEqual(onPage);
    // A section without a column form has nothing to hide.
    expect(defineSection(spec).columnHides).toBeUndefined();
  });

  it("puts a section with reversed colours on the theme's reversed colours (2.4, F-DS-3)", () => {
    const band = (colors?: string): NodeDoc => ({
      type: "Section",
      props: { id: "b", ...(colors === undefined ? {} : { colors }), content: [] },
    });
    const html = (node: NodeDoc) => renderNodesToHtml([node], siteLibrary, EDITOR_RENDER_CONTEXT);

    expect(html(band("inverse"))).toMatch(
      /^<section class="site-section [^"]*" data-theme="wf_inverse">/,
    );
    // The page's colours, as every section had before 2.4: no theme of its own.
    for (const colors of [undefined, "page", "neither"]) {
      expect(html(band(colors))).not.toContain("data-theme");
    }
    // Every section in the catalogue has the option.
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      if (def.place === "section") expect(def.fields.colors, type).toBe(COLORS_FIELD);
    }
  });

  it.each(["id", "type", "props"])(
    "refuses a section whose list items have a field named %s, as defineComponent does (R14)",
    (itemField) => {
      expect(() =>
        defineSection({
          label: "Plans",
          icon: "star",
          name: "plans",
          fields: {
            plans: {
              kind: "list",
              label: "Plans",
              itemLabel: "Plan",
              fields: { [itemField]: { kind: "text", label: "Kind" } },
              defaults: {},
            },
          },
          defaults: { contentWidth: "wide", plans: [] },
          render: () => null,
        }),
      ).toThrow(`'Plans' names a field of "plans"'s items "${itemField}", which items can't have`);
    },
  );

  it("starts every section on the page's colours, as one with no value has, but Scrolling text", () => {
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      if (def.place !== "section") continue;
      // A thin band between two sections, in the other colours to stand out (#1573).
      expect(def.defaults.colors, type).toBe(type === "ScrollingText" ? "inverse" : "page");
    }
  });

  it("refuses a section that declares its own colours", () => {
    expect(() =>
      defineSection({
        label: "Band",
        icon: "star",
        name: "band",
        // @ts-expect-error: the frame adds the colours.
        fields: { colors: COLORS_FIELD },
        defaults: { contentWidth: "wide" },
        render: () => null,
      }),
    ).toThrow(`'Band' declares its own "colors": defineSection adds it`);
  });
});

describe("the typography and button primitives (2.19)", () => {
  const html = everything();
  const titles = new Set<string>(Object.values(TITLE_CLASSES));
  const buttons = Object.values(BUTTON_CLASSES);

  it("titles every heading with the catalogue's title classes", () => {
    const headings = classesOf(html, "h1|h2|h3|h4|h5|h6");
    expect(headings.length).toBeGreaterThan(5);
    for (const classes of headings) expect(titles, classes).toContain(classes);
  });

  it("sets running text with the body-text classes only, and a lead with the lead classes", () => {
    const body = classesOf(html).filter((classes) => classes.split(" ").includes("text-body"));
    expect(body.length).toBeGreaterThan(2);
    const leads = body.filter((classes) => !classes.includes(BODY_TEXT_CLASSES));
    // A Hero's, a Call to action's and a carousel's lead (#419's follow-up in 2.13a).
    expect(leads.length).toBeGreaterThan(0);
    for (const classes of leads) expect(classes.split(" "), classes).toContain(LEAD_TEXT_CLASSES);
  });

  it("marks the lists in rich text, never the element the classes are on (#388)", () => {
    // Only lists inside: the List element's own <ul> carries the body-text classes too, and keeps
    // its own markers (bullets, numbers or none).
    const rules = RICH_TEXT_LIST_CLASSES.split(" ");
    expect(rules).toEqual(expect.arrayContaining(["[&_ul]:list-disc", "[&_ol]:list-decimal"]));
    for (const rule of rules) expect(rule, rule).toMatch(/^\[&_(ul|ol)\]:/);
    expect(BODY_TEXT_CLASSES).toContain(RICH_TEXT_LIST_CLASSES);

    const text = renderNodesToHtml(
      [{ type: "Text", props: { id: "list", text: "<ul><li>Bread</li><li>Cakes</li></ul>" } }],
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    expect(text).toContain("[&amp;_ul]:list-disc");
    expect(text).toContain("<ul><li>Bread</li><li>Cakes</li></ul>");
  });

  it("draws every button with the button classes, placing classes after them", () => {
    // A group's own class may come first, as on a carousel's dot (`IconButton`'s `before`).
    const drawn = classesOf(html)
      .filter((classes) => classes.split(" ").includes("btn"))
      .map((classes) => classes.replace(/^group\/\S+ /, ""));
    expect(drawn.length).toBeGreaterThan(5);
    for (const classes of drawn) {
      expect(
        buttons.some((button) => classes === button || classes.startsWith(`${button} `)),
        classes,
      ).toBe(true);
    }
  });
});
