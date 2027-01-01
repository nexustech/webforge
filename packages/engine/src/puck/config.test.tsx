import type { ComponentConfig } from "@puckeditor/core";
import { HIDDEN_ATTRIBUTE, type OwnDrawing } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import {
  type ComponentDef,
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  type FieldDef,
  type RenderContext,
  siteLibrary,
  slotComponent,
  textValue,
  withStoredComponents,
} from "@webforge/site-components";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isTextField, toPuckConfig } from "./config.js";
import { NOT_READY_CLASS, NOTE_ATTRIBUTE } from "./puck-dom.js";
import { fixedRenderContext } from "./render-context-store.js";
import { FormatToolbar } from "./rich-text.js";
import { RICH_TEXT_OPTIONS } from "./rich-text-options.js";
import { ROOT_ZONE } from "./tree.js";

const library: ComponentLibrary = {
  components: {
    Section: {
      label: "Section",
      place: "section",
      fields: { content: { kind: "slot", label: "Content", allow: ["Text"] } },
      defaults: { content: [] },
      render: (props) => {
        const Content = slotComponent(props, "content");
        return (
          <section data-id={props.id}>
            <Content />
          </section>
        );
      },
    },
    Text: {
      label: "Text",
      fields: {
        title: { kind: "text", label: "Title" },
        body: { kind: "richtext", label: "Body" },
        size: { kind: "select", label: "Size", options: [{ label: "Large", value: "large" }] },
        any: { kind: "slot", label: "Anything" },
      },
      defaults: { title: "Title" },
      render: ({ values }) => (
        <p>
          {textValue(values.title)}|{textValue(values.size)}
        </p>
      ),
    },
  },
};

describe("toPuckConfig", () => {
  const config = toPuckConfig(library);
  const component = (type: string) => config.components[type] as ComponentConfig;

  it("leaves the elements in a component's defaults without ids, so Puck gives each copy its own (2.9)", () => {
    const withChildren = toPuckConfig({
      components: {
        ...library.components,
        Pair: {
          ...(library.components.Section as ComponentDef),
          place: "element",
          defaults: {
            content: [{ type: "Text", props: { id: "default-text", title: "One" } }],
          },
        },
      },
    });

    expect((withChildren.components.Pair as ComponentConfig).defaultProps).toEqual({
      content: [{ type: "Text", props: { title: "One" } }],
    });
  });

  it("maps every field kind to a Puck field", () => {
    expect(component("Text").fields).toEqual({
      title: { type: "text", label: "Title", contentEditable: false },
      body: {
        type: "richtext",
        label: "Body",
        contentEditable: true,
        options: RICH_TEXT_OPTIONS,
        renderInlineMenu: FormatToolbar,
        // The editor's name (#465), the caret read before it's used (#3079), how it reads a stored
        // text (#3056), quotations (#3143), the theme's highlight and text colour (2.25, ST-3), and
        // Markdown pasted as its formatting (6.10b, BS9-4).
        tiptap: {
          extensions: [
            expect.objectContaining({ name: "webforgeEditorName" }),
            expect.objectContaining({ name: "webforgeReadCaret" }),
            expect.objectContaining({ name: "webforgeStoredText" }),
            expect.objectContaining({ name: "webforgeTypedSpaces" }),
            expect.objectContaining({ name: "blockquote" }),
            expect.objectContaining({ name: "themeHighlight" }),
            expect.objectContaining({ name: "themeColor" }),
            expect.objectContaining({ name: "webforgeMarkdownPaste" }),
          ],
        },
      },
      size: { type: "select", label: "Size", options: [{ label: "Large", value: "large" }] },
      any: { type: "slot", label: "Anything" },
      // Its example marks, kept as they are (#1228).
      examples: { type: "object", objectFields: {} },
    });
    expect(component("Section").fields).toEqual({
      content: { type: "slot", label: "Content", allow: ["Text"] },
    });
  });

  it("gives every kind of field a Puck field (2.20, B5)", () => {
    // One field of each kind: a new kind fails the type check here until it has one, and then
    // this test until toPuckField maps it.
    const fields = {
      text: { kind: "text", label: "Text" },
      richtext: { kind: "richtext", label: "Rich text" },
      select: { kind: "select", label: "Select", options: [{ label: "A", value: "a" }] },
      toggle: { kind: "toggle", label: "Toggle" },
      slider: { kind: "slider", label: "Slider", steps: [{ label: "A", value: "a" }] },
      color: { kind: "color", label: "Colour", options: [{ label: "A", value: "a" }] },
      spacing: { kind: "spacing", label: "Spacing", options: [{ label: "A", value: "a" }] },
      box: { kind: "box", label: "Padding", property: "padding" },
      slot: { kind: "slot", label: "Slot" },
      media: { kind: "media", label: "Image" },
      link: { kind: "link", label: "Link" },
      icon: { kind: "icon", label: "Icon" },
      code: { kind: "code", label: "Code" },
      pages: { kind: "pages", label: "Pages", from: "menu" },
      list: { kind: "list", label: "List", itemLabel: "Item", fields: {}, defaults: {} },
    } satisfies { readonly [K in FieldDef["kind"]]: Extract<FieldDef, { readonly kind: K }> };
    const every = toPuckConfig({
      components: {
        Every: { label: "Every", fields, defaults: {}, render: () => null },
      },
    });

    const mapped = (every.components.Every as ComponentConfig).fields ?? {};
    expect(Object.keys(fields).filter((kind) => mapped[kind]?.type === undefined)).toEqual([]);
  });

  it("gives an element with bindable text a field for its bindings, so Puck leaves them as they are", () => {
    const bound = toPuckConfig({
      components: {
        Heading: {
          label: "Heading",
          fields: {
            text: { kind: "text", label: "Text", inline: true, bindable: ["contact.phone"] },
          },
          defaults: {},
          render: () => null,
        },
      },
    }).components.Heading as ComponentConfig;

    expect(bound.fields?.bindings).toEqual({ type: "object", objectFields: {} });
    expect(component("Text").fields).not.toHaveProperty("bindings");
  });

  it("gives an element with text a field for its example marks, so Puck leaves them as they are (#1228)", () => {
    expect(component("Text").fields?.examples).toEqual({ type: "object", objectFields: {} });
    const noText = toPuckConfig({
      components: { Spacer: { label: "Spacer", fields: {}, defaults: {}, render: () => null } },
    }).components.Spacer as ComponentConfig;
    expect(noText.fields).not.toHaveProperty("examples");
    // Text in its list's items only: its items' marks are kept too.
    const listed = toPuckConfig({
      components: {
        Faq: {
          label: "Faq",
          fields: {
            items: {
              kind: "list",
              label: "Questions",
              itemLabel: "Question",
              fields: { answer: { kind: "text", label: "Answer" } },
              defaults: {},
            },
          },
          defaults: {},
          render: () => null,
        },
      },
    }).components.Faq as ComponentConfig;
    expect(listed.fields?.examples).toEqual({ type: "object", objectFields: {} });
  });

  it("allows only the site's rich-text formatting and safe link addresses (F-ED-3)", () => {
    const { heading, underline, strike, code, codeBlock, blockquote, link } = RICH_TEXT_OPTIONS;
    expect([heading, strike, code, codeBlock, blockquote]).toEqual(Array(5).fill(false));
    // Underline, with Mod+U (2.25, ST-3).
    expect(underline).toEqual({});
    const allowed = link === false ? undefined : link?.isAllowedUri;
    const check = (url: string) =>
      allowed?.(url, { defaultValidate: () => true, protocols: [], defaultProtocol: "https" });
    expect(
      ["https://a.example", "mailto:a@b.c", "tel:+44", "webforge:page/p", "webforge:file/m"].map(
        check,
      ),
    ).toEqual([true, true, true, true, true]);
    expect(["javascript:alert(1)", "file:///c:/x", "data:text/html,x"].map(check)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("keeps labels and defaults and hides Puck's default page fields", () => {
    expect(component("Text").label).toBe("Text");
    expect(component("Text").defaultProps).toEqual({ title: "Title" });
    expect(config.root?.fields).toEqual({});
  });

  it("lets only sections go at the page's top level while editing (F-ED-1)", () => {
    const renderDropZone = vi.fn(() => null);
    const render = config.root?.render as unknown as (props: {
      puck: { isEditing: boolean; renderDropZone: typeof renderDropZone };
      children: ReactNode;
    }) => ReactNode;

    renderToStaticMarkup(render({ puck: { isEditing: true, renderDropZone }, children: null }));
    // Marked, so a theme's sections can alternate on the canvas as on the page (2.13d).
    expect(renderDropZone).toHaveBeenCalledWith({
      zone: ROOT_ZONE,
      allow: ["Section"],
      className: "wf-sections",
    });

    // Static HTML has Puck's own top level.
    const html = renderToStaticMarkup(
      render({ puck: { isEditing: false, renderDropZone }, children: <p>page</p> }),
    );
    expect(html).toBe("<p>page</p>");
    expect(renderDropZone).toHaveBeenCalledTimes(1);
  });

  it("passes field values, the id and slot components to render", () => {
    const Section = component("Section").render as (props: Record<string, unknown>) => ReactNode;
    const Text = component("Text").render as (props: Record<string, unknown>) => ReactNode;
    const Slot = () => <i>slot</i>;

    expect(renderToStaticMarkup(<Section id="s1" content={Slot} puck={{}} />)).toBe(
      '<section data-id="s1"><i>slot</i></section>',
    );
    expect(renderToStaticMarkup(<Section content={[]} />)).toBe('<section data-id=""></section>');
    expect(renderToStaticMarkup(<Text id="t" title="Hi" size="large" body="x" />)).toBe(
      "<p>Hi|large</p>",
    );
  });

  it("draws a site's own component as what it drew, or a notice with its name and why (C1, C4)", () => {
    let drawing: OwnDrawing | undefined;
    const own = toPuckConfig(
      withStoredComponents(library, [
        testComponent("pricecard0000000", {
          label: "Price card",
          fields: { title: { kind: "text", label: "Title" } },
          defaults: { title: "Ours" },
        }),
      ]),
      undefined,
      fixedRenderContext(() => ({ ...EDITOR_RENDER_CONTEXT, drawing: () => drawing })),
    );
    const PriceCard = (own.components["custom:pricecard0000000"] as ComponentConfig).render as (
      props: Record<string, unknown>,
    ) => ReactNode;
    const shown = (next: OwnDrawing | undefined, props: Record<string, unknown> = {}) => {
      drawing = next;
      return renderToStaticMarkup(<PriceCard id="p" title="Ours" {...props} />);
    };
    const notice = (words: string) => `<div class="${NOT_READY_CLASS}">${words}</div>`;

    expect(shown(undefined)).toBe(notice("“Price card” isn’t ready to show yet."));
    expect(shown({ problem: "untrusted" })).toBe(
      notice("You haven’t chosen to keep the code in “Price card”, so it isn’t shown."),
    );
    expect(shown({ problem: "values" })).toBe(
      notice("“Price card” can’t be shown with what’s in it now. Change it in the Edit panel."),
    );
    expect(shown({ problem: "code" })).toBe(
      notice(
        "“Price card” can’t be shown, because something is wrong in its code. You can delete it, or ask whoever made it to fix it.",
      ),
    );
    // Told from what it drew, on the canvas and in a build alike.
    expect(shown({ html: "<li>Cakes</li>" })).toBe(
      notice(
        "“Price card” can’t be shown. Its code has a list item that isn’t in a list. You can delete it, or ask whoever made it to fix it.",
      ),
    );
    expect(shown({ html: "<td>Cakes</td>" })).toBe(
      notice(
        "“Price card” can’t be shown. Its code has a table row or cell that isn’t in a table. You can delete it, or ask whoever made it to fix it.",
      ),
    );
    expect(shown({ problem: "newer" })).toBe(
      notice("This version of Webforge can’t show this item."),
    );
    expect(shown({ html: "<script>x()</script>" })).toBe(
      notice(
        "“Price card” has nothing to show. Change it in the Edit panel, or ask whoever made it to fix it.",
      ),
    );
    // Drawn, with what any element's root has: its Advanced class, and the canvas's marks.
    const classes =
      "wf-own relative isolate flow-root contain-layout overflow-clip [overflow-clip-margin:40px]";
    expect(shown({ html: "<p>£4</p>" })).toBe(`<div class="${classes}"><p>£4</p></div>`);
    expect(
      shown({ html: "<p>£4</p>" }, { hidden: true, advanced: { className: "lg:hidden" } }),
    ).toBe(`<div class="${classes} lg:hidden" ${HIDDEN_ATTRIBUTE}=""><p>£4</p></div>`);
    // Its fields are its descriptor's, as for any component with text (and its example marks).
    expect(Object.keys(own.components["custom:pricecard0000000"]?.fields ?? {})).toEqual([
      "title",
      "examples",
    ]);
  });

  it("puts a site's own component's picture and rich text in as they're stored (#2163)", () => {
    const own = toPuckConfig(
      withStoredComponents(library, [
        testComponent("photocard0000000", {
          label: "Photo card",
          fields: {
            photo: { kind: "media", label: "Photo" },
            blurb: { kind: "richtext", label: "Blurb" },
          },
          defaults: { blurb: "" },
        }),
      ]),
      undefined,
      fixedRenderContext(() => ({
        ...EDITOR_RENDER_CONTEXT,
        emptyImage: () => "No image yet",
        drawing: () => ({
          html: '<img data-wf-field="photo"><div data-wf-field="blurb"></div>',
        }),
      })),
    ).components["custom:photocard0000000"] as ComponentConfig;
    // As text, or Puck would put an editor in the place of its value.
    expect(own.fields?.blurb).toEqual({ type: "text", label: "Blurb" });
    const PhotoCard = own.render as (props: Record<string, unknown>) => ReactNode;

    const html = renderToStaticMarkup(<PhotoCard id="p" blurb="<p>Baked <b>here</b></p>" />);
    expect(html).toContain("No image yet");
    expect(html).toContain("<div><p>Baked <b>here</b></p></div>");
  });

  it("doesn't send anyone to the Edit panel for a site's own component with no fields (C4)", () => {
    let drawing: OwnDrawing = { problem: "values" };
    const own = toPuckConfig(
      withStoredComponents(library, [
        testComponent("banner0000000000", { label: "Banner", fields: {}, defaults: {} }),
      ]),
      undefined,
      fixedRenderContext(() => ({ ...EDITOR_RENDER_CONTEXT, drawing: () => drawing })),
    );
    const Banner = (own.components["custom:banner0000000000"] as ComponentConfig).render as (
      props: Record<string, unknown>,
    ) => ReactNode;
    expect(renderToStaticMarkup(<Banner id="b" />)).toContain(
      "“Banner” can’t be shown, because something is wrong in its code. You can delete it,",
    );
    drawing = { html: '<img src="https://example.com/cake.jpg">' };
    expect(renderToStaticMarkup(<Banner id="b" />)).toContain(
      "“Banner” has nothing to show. You can delete it, or ask whoever made it to fix it.",
    );
  });

  it("drops into a slot of wrapping rows both ways, as into a grid (#1372)", () => {
    const rows = (className: string): ComponentLibrary => ({
      components: {
        Cards: {
          label: "Cards",
          place: "section",
          fields: { items: { kind: "slot", label: "Items" } },
          defaults: { items: [] },
          render: (props) => {
            const Items = slotComponent(props, "items");
            return <Items className={className} />;
          },
        },
      },
    });
    const Slot = (props: { readonly className?: string; readonly collisionAxis?: string }) => (
      <i>{props.collisionAxis ?? "auto"}</i>
    );
    const draw = (className: string) => {
      const Cards = toPuckConfig(rows(className)).components.Cards?.render as (
        props: Record<string, unknown>,
      ) => ReactNode;
      return renderToStaticMarkup(<Cards id="c" items={Slot} puck={{}} />);
    };

    expect(draw("flex flex-wrap justify-center gap-6")).toBe("<i>dynamic</i>");
    // Puck reads anything else from its layout, as before.
    expect(draw("flex gap-6")).toBe("<i>auto</i>");
    expect(draw("grid md:grid-cols-3")).toBe("<i>auto</i>");
  });

  it("marks a section that has a column form for the Footer on its <section> (5.39)", () => {
    const ContactDetails = toPuckConfig(siteLibrary).components.ContactDetails?.render as (
      props: Record<string, unknown>,
    ) => ReactNode;
    const html = renderToStaticMarkup(
      <ContactDetails
        id="c"
        title="Visit"
        hidden
        note="Check the hours"
        advanced={{ anchorId: "contact" }}
      />,
    );

    expect(html).toMatch(
      new RegExp(
        `^<section class="site-contact [^>]*id="contact" ${HIDDEN_ATTRIBUTE}="" ${NOTE_ATTRIBUTE}="">`,
      ),
    );
  });
});

describe("toPuckConfig render context", () => {
  it("renders with the context as it is at render time: no images until the app gives some", () => {
    const withImage: ComponentLibrary = {
      components: {
        Photo: {
          label: "Photo",
          fields: { image: { kind: "media", label: "Image" } },
          defaults: {},
          render: ({ context }) => <img alt="" src={context.image("shop")?.src ?? "none"} />,
        },
      },
    };
    let context: RenderContext = EDITOR_RENDER_CONTEXT;
    const config = toPuckConfig(
      withImage,
      () => 0,
      fixedRenderContext(() => context),
    );
    const Photo = config.components.Photo?.render as (props: Record<string, unknown>) => ReactNode;

    expect(renderToStaticMarkup(<Photo id="p" />)).toContain('<img alt="" src="none"/>');
    context = {
      ...EDITOR_RENDER_CONTEXT,
      image: (id) => ({
        sources: [],
        src: `webforge-media://original/${id}`,
        fallback: { type: "image/jpeg", srcset: "" },
        width: 1,
        height: 1,
        alt: "",
      }),
    };
    expect(renderToStaticMarkup(<Photo id="p" />)).toContain(
      '<img alt="" src="webforge-media://original/shop"/>',
    );
  });
});

describe("isTextField", () => {
  it("is true for text and rich-text fields only", () => {
    expect(isTextField(library, "Text", "title")).toBe(true);
    expect(isTextField(library, "Text", "body")).toBe(true);
    expect(isTextField(library, "Text", "size")).toBe(false);
    expect(isTextField(library, "Missing", "title")).toBe(false);
  });
});
