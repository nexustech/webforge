import type { OwnDrawing } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { cleanedDrawing, OWN_CLASSES_MAX, OWN_DRAWING_MAX } from "./own-cleaned.js";
import { filledDrawing, OWN_DRAWING_CLASSES } from "./own-drawing.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { withStoredComponents } from "./stored-component.js";

const htmlOf = (html: string) =>
  filledDrawing(
    { place: "element", fields: {}, defaults: {} },
    { id: "e", values: {}, context: { ...EDITOR_RENDER_CONTEXT, drawing: () => ({ html }) } },
  );

describe("a drawing of a site's own component, as it may be shown (C4, ADR 0028 point 7)", () => {
  it("keeps what's written, without what runs, loads or posts", () => {
    expect(
      htmlOf('<p class="p-8" onclick="x()">Hi</p><script>x()</script><iframe src="/a"></iframe>'),
    ).toEqual({ html: '<p class="p-8">Hi</p>' });
  });

  it("is cleaned once, however often it's asked for", () => {
    let reads = 0;
    const drawing: OwnDrawing = {
      get html() {
        reads += 1;
        return "<p>Hi</p>";
      },
    };
    const first = cleanedDrawing(drawing);
    const after = reads;
    expect(cleanedDrawing(drawing)).toBe(first);
    expect(reads).toBe(after);
  });

  it("isn't shown with more classes than the canvas can compile, each counted once (#2163)", () => {
    const names = Array.from({ length: OWN_CLASSES_MAX }, (_, n) => `p-${n}`);
    const lines = names.map((name) => `<p class="${name} p-1"> class="a${name}"</p>`).join("");
    expect(htmlOf(lines)).toHaveProperty("html");
    expect(htmlOf(`${lines}<p class="m-1">One more</p>`)).toEqual({ problem: "too-many-classes" });
  });

  it("isn't shown past the limit, counted before it's cleaned, as its values are too much", () => {
    const long = (length: number) => `<p>${"a".repeat(length - 7)}</p>`;
    expect(htmlOf(long(OWN_DRAWING_MAX))).toHaveProperty("html");
    expect(htmlOf(long(OWN_DRAWING_MAX + 1))).toEqual({ problem: "values" });
    // Each `&` is written `&amp;`, and a build cleans what's been cleaned: the two must agree.
    expect(htmlOf(`<p>${"& ".repeat(20_000)}</p>`)).toEqual({ problem: "values" });
    expect(htmlOf(`<p>Hi</p><script>${"a".repeat(OWN_DRAWING_MAX)}</script>`)).toEqual({
      problem: "values",
    });
  });

  it("has a list's item in no place of it once the button round it is a word of a link", () => {
    const button = "<button><li>x</li></button>";
    expect(htmlOf(`<p>Hi</p>${button}`)).toHaveProperty("html");
    for (const html of [`<a href="#x">${button}</a>`, `<a><p>Hi</p><i>${button}</i></a>`]) {
      expect(htmlOf(html), html).toEqual({ problem: "loose-list-item" });
    }
  });

  it.each([
    "",
    " \n ",
    "<script>x()</script>",
    "<section><p></p></section>",
    "<p>&nbsp;</p>",
    '<p class=""></p>',
    '<h2 class="text-3xl font-bold"></h2>',
    '<section><h2 class="text-3xl"></h2><p style="color: red"> </p></section>',
    '<img src="https://example.com/cake.jpg">',
    '<img class="w-full" src="https://example.com/cake.jpg" alt="A cake">',
  ])("has nothing to show in %j", (html) => {
    expect(htmlOf(html)).toEqual({ problem: "empty" });
  });

  it.each([
    "<b>0</b>",
    "<hr>",
    '<div class="h-8 bg-primary"></div>',
    '<svg><circle r="2"></circle></svg>',
    '<img src="data:image/png;base64,AAAA">',
    '<img class="w-full" alt="A cake > a bun" src="data:image/png;base64,AAAA">',
    '<h2 class="text-3xl">Cakes</h2>',
    '<section class="h-8 bg-primary"><h2 class="text-3xl"></h2></section>',
  ])("has something to show in %j", (html) => {
    expect(htmlOf(html)).toHaveProperty("html");
  });

  it("isn't shown when it asks for a script that isn't offered (#2164)", () => {
    expect(htmlOf('<p>Hi</p><div data-wf-behaviour="consent"></div>')).toEqual({
      problem: "unknown-behaviour",
    });
  });

  it("passes on why there's none", () => {
    expect(cleanedDrawing({ problem: "code" })).toEqual({ problem: "code" });
  });
});

describe("the element a site's own component draws (C4)", () => {
  const drawn = (place: "section" | "element", drawing: OwnDrawing | undefined) => {
    const component = testComponent("pricecard0000000", { place });
    const def = withStoredComponents(siteLibrary, [component]).components[component.type];
    const asked: string[] = [];
    const html = renderToStaticMarkup(
      def?.render({
        id: "p",
        values: {},
        slots: {},
        context: {
          ...EDITOR_RENDER_CONTEXT,
          drawing: (id) => {
            asked.push(id);
            return drawing;
          },
        },
      }),
    );
    expect(asked).toEqual(["p"]);
    return html;
  };

  it("is a section for a section, or a div, with its cleaned drawing kept to itself", () => {
    const drawing = { html: '<p onclick="x()">Hi</p>' };
    expect(drawn("section", drawing)).toBe(
      `<section class="wf-own ${OWN_DRAWING_CLASSES.join(" ")}"><p>Hi</p></section>`,
    );
    expect(drawn("element", drawing)).toBe(
      `<div class="wf-own ${OWN_DRAWING_CLASSES.join(" ")}"><p>Hi</p></div>`,
    );
  });

  it("is nothing without a drawing, or with one that can't be shown", () => {
    expect(drawn("section", undefined)).toBe("");
    expect(drawn("section", { problem: "untrusted" })).toBe("");
    expect(drawn("section", { html: "" })).toBe("");
  });
});
