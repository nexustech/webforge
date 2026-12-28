import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { catalogueOf } from "./catalogue-of.js";
import { fieldsHiddenBy } from "./component-def.js";
import { withComponents } from "./define.js";
import { defineSection, OPTIONAL_TEXT_FIELDS, TITLE_FIELD } from "./frame.js";
import { hideableFieldsOf } from "./hidden-fields.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import { colourUseOf } from "./text-colour-fields.js";
import { SectionHeader, SectionIntro, SectionTitle } from "./typography.js";

/** What a section drew before #1997: its title and intro in a wrapper of `classes`, if any. */
const written = (classes?: string) =>
  renderToStaticMarkup(
    <div className={classes}>
      <SectionTitle>Our menu</SectionTitle>
      <SectionIntro className="mt-4">Baked each morning.</SectionIntro>
    </div>,
  );

describe("SectionHeader (#1997)", () => {
  it("draws the title and intro in a plain wrapper at the start, as the sections wrote it", () => {
    expect(
      renderToStaticMarkup(<SectionHeader title="Our menu" text="Baked each morning." />),
    ).toBe(written());
  });

  it("centres them, or centres them at a readable width", () => {
    expect(
      renderToStaticMarkup(
        <SectionHeader title="Our menu" text="Baked each morning." align="centre" />,
      ),
    ).toBe(written("text-center"));
    expect(
      renderToStaticMarkup(
        <SectionHeader title="Our menu" text="Baked each morning." align="narrow" />,
      ),
    ).toBe(written("mx-auto max-w-3xl text-center"));
  });

  it("draws them without a wrapper when bare, in its parent's", () => {
    expect(
      renderToStaticMarkup(<SectionHeader title="Our menu" text="Baked each morning." bare />),
    ).toBe(
      renderToStaticMarkup(
        <>
          <SectionTitle>Our menu</SectionTitle>
          <SectionIntro className="mt-4">Baked each morning.</SectionIntro>
        </>,
      ),
    );
  });

  it("still draws an empty intro for a section stored without its text, as the canvas does", () => {
    // A stored section's values aren't merged with its defaults in the export, so its `text` can
    // be missing whatever its type says.
    const stored: { readonly text?: string } = {};
    expect(renderToStaticMarkup(<SectionHeader title="Our menu" text={stored.text} />)).toBe(
      renderToStaticMarkup(
        <div>
          <SectionTitle>Our menu</SectionTitle>
          <SectionIntro className="mt-4">{undefined}</SectionIntro>
        </div>,
      ),
    );
  });
});

describe("a section's text with a switch (#2966)", () => {
  const PLACES = [{}, { align: "centre" }, { align: "narrow" }, { bare: true }] as const;
  /** A section that gains a text, placed as `place`, as #1608 and the others will use the pair. */
  const gains = (place: (typeof PLACES)[number]) => ({
    components: {
      Gains: defineSection({
        label: "Gains a text",
        icon: "star",
        name: "gains",
        fields: { title: TITLE_FIELD, ...OPTIONAL_TEXT_FIELDS },
        defaults: {
          contentWidth: "wide",
          title: "Questions",
          showText: false,
          text: "<p>Starter words.</p>",
        },
        render: ({ values }) => (
          <SectionHeader
            title={values.title}
            text={values.text}
            showText={values.showText === true}
            {...place}
          />
        ),
      }),
    },
  });
  const words = "<p>Ask us anything.</p>";

  it("isn't exported while it's off or was never set, and is as any section's while it's on", () => {
    for (const place of PLACES) {
      const drawn = (values: Readonly<Record<string, unknown>>) =>
        renderNodesToHtml(
          [{ type: "Gains", props: { id: "it", title: "Questions", ...values } }],
          gains(place),
          EDITOR_RENDER_CONTEXT,
        );
      const untouched = drawn({});
      expect(untouched).toContain("Questions");
      expect(untouched).not.toContain("mt-4");
      expect(drawn({ showText: false, text: words })).toBe(untouched);
      expect(drawn({ text: words })).toBe(untouched);
      const on = drawn({ showText: true, text: words });
      expect(on).toContain(`<div class="contents">${words}</div>`);
      expect(on).toContain('<div class="mt-4 text-body');
    }
  });

  it("is drawn on the canvas, where it's an editor, only while it's on, in each place", () => {
    const editor = <div className="editor" />;
    for (const place of PLACES) {
      const drawn = (showText?: boolean) =>
        renderToStaticMarkup(
          <SectionHeader
            title="Our menu"
            text={editor}
            {...place}
            {...(showText === undefined ? {} : { showText })}
          />,
        );
      expect(drawn(false)).not.toMatch(/editor|mt-4/);
      expect(drawn(true)).toContain('<div class="editor"></div>');
      // As a section without the switch draws it.
      expect(drawn(true)).toBe(drawn());
    }
  });

  it("is read by nothing while it's off, and gives the section a subtitle to colour", () => {
    const library = gains({});
    const def = library.components.Gains;
    for (const values of [{}, { showText: false }]) {
      expect(fieldsHiddenBy(def, values).has("text")).toBe(true);
    }
    expect(fieldsHiddenBy(def, { showText: true }).has("text")).toBe(false);
    const component = catalogueOf(library).Gains;
    expect(component?.subtitleField).toBe("text");
    expect(colourUseOf(component, "lookSubtitleColor", { showText: true })?.styles).toEqual([
      "body",
    ]);
    // No colour is measured for a text that isn't drawn.
    for (const values of [{}, { showText: false }]) {
      expect(colourUseOf(component, "lookSubtitleColor", values)).toBeUndefined();
    }
    // An AI app reads that the text needs the switch.
    expect(component?.fields.text?.help).toContain("Text under the title");
  });

  it("keeps a subtitle setting a section stored without a subtitle, which draws nothing until it has one (#2947)", () => {
    const stored = { lookSubtitleSize: "h5", lookSubtitleCase: "uppercase" };
    const drawn = (type: string, props: Readonly<Record<string, unknown>>) =>
      renderNodesToHtml(
        [{ type, props: { ...siteLibrary.components[type]?.defaults, id: "it", ...props } }],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      );
    for (const type of ["Logos", "LatestPosts", "Testimonials"]) {
      expect(drawn(type, stored), type).toBe(drawn(type, {}));
    }
    expect(drawn("Testimonials", { ...stored, showText: true })).toContain("uppercase!");
  });

  it("hides no text for a component whose own showText isn't a switch", () => {
    const fields = {
      showText: { kind: "select", label: "Show text", options: [] },
      text: OPTIONAL_TEXT_FIELDS.text,
    } as const;
    expect(fieldsHiddenBy({ fields }, { showText: "above" }).has("text")).toBe(false);
    expect(hideableFieldsOf({ fields }).has("text")).toBe(false);
    expect(hideableFieldsOf({ fields: OPTIONAL_TEXT_FIELDS }).has("text")).toBe(true);
  });

  it("is obeyed by every component that has it, in each layout: it draws its text only while it's on", () => {
    const library = withComponents(siteLibrary, gains({}).components);
    let checked = 0;
    for (const [type, def] of Object.entries(library.components)) {
      if (def.fields.showText?.kind !== "toggle") continue;
      const variant = def.fields.variant;
      const layouts = variant?.kind === "select" ? variant.options.map(({ value }) => value) : [""];
      for (const layout of layouts) {
        for (const showText of [undefined, false, true]) {
          const props = { ...def.defaults, id: "it", variant: layout, text: words, showText };
          const html = renderNodesToHtml([{ type, props }], library, EDITOR_RENDER_CONTEXT);
          expect(html.includes(words), `${type} ${layout} ${showText}`).toBe(showText === true);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
