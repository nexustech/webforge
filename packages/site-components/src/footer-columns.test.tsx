import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  EDITOR_RENDER_CONTEXT,
  footerColumnsOf,
  renderNodesToHtml,
  renderPage,
  siteLibrary,
} from "./index.js";
import type { RenderContext } from "./schema.js";

// A Footer with nothing in its columns on the canvas (#2983): laid out as the site lays it out,
// under the place its columns go. What the canvas is told is `RenderContext.footerColumns`.

const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  pageLinks: [
    { pageId: "terms", label: "Terms", href: "terms.html", current: false },
    { pageId: "privacy", label: "Privacy", href: "privacy.html", current: false },
  ],
};

const text = (id: string, props = {}): NodeDoc => ({
  type: "Text",
  props: { id, text: "<p>Open daily</p>", ...props },
});
const column = (content: readonly NodeDoc[], props = {}): NodeDoc => ({
  type: "FooterColumn",
  props: { id: `column-${content.length}`, content, ...props },
});
const footer = (columns: readonly NodeDoc[], props = {}): NodeDoc => ({
  type: "Footer",
  props: { id: "footer", text: "© Rosa's Bakery", links: ["terms", "privacy"], columns, ...props },
});
const draw = (node: NodeDoc, more: Partial<RenderContext> = {}) =>
  renderNodesToHtml([node], siteLibrary, { ...context, ...more });

describe("a Footer with nothing in its columns, as the canvas draws it (#2983)", () => {
  it.each([
    ["columns", "footer", "footer sm:footer-horizontal", ["", ""]],
    [
      "centred",
      "footer footer-center grid-flow-row",
      "footer footer-center",
      ['<div class="w-full grid-flow-col-dense gap-x-[1rem] gap-y-[2.5rem]">', "</div>"],
    ],
  ])(
    "has what the site's %s layout has, whole, under the place for columns",
    (variant, outer, grid, row) => {
      const node = footer([], { variant });
      const site = draw(node);
      const inner = site.match(
        /^<footer class="site-footer ([^"]*) bg-base-200[^>]*>(.*)<\/footer>$/,
      );
      expect(inner?.[1]).toBe(grid);
      expect(inner?.[2]).toContain("Terms");

      const canvas = draw(node, { footerColumns: "none" });

      const start = `<footer class="site-footer ${outer} bg-base-200 p-8 text-base-content"><div class="site-footer-columns `;
      expect(canvas.slice(0, start.length)).toBe(start);
      expect(canvas).toContain(`</div>${row[0]}${inner?.[2] ?? "nothing"}${row[1]}</footer>`);
      // Once, as on the site: a site's own CSS for it would reach a second one too (#3052).
      expect(canvas.match(/class="[^"]*(?<![\w-])footer(?![\w-])/g)).toHaveLength(1);
      expect(canvas).not.toContain("site-footer-line");
    },
  );

  it("has nothing under the place for columns with no text or links", () => {
    const canvas = draw(
      // Bound to a phone number the site hasn't got.
      footer([], { bindings: { text: "contact.phone" }, links: [] }),
      { footerColumns: "none", setting: () => undefined },
    );

    expect(canvas).toContain("site-footer-columns");
    expect(canvas).toMatch(/<\/div><\/footer>$/);
  });

  it("keeps a column with nothing in it, to drop into", () => {
    const node = footer([column([])]);

    expect(draw(node, { footerColumns: "none" })).toContain('class="site-footer-column min-w-0"');
    expect(draw(node)).not.toContain("site-footer-column");
  });

  it("is drawn as the site draws it once a column shows something", () => {
    for (const variant of ["columns", "centred"]) {
      const node = footer([column([text("hours")])], { variant });
      expect(draw(node)).toContain("site-footer-line");
      expect(draw(node, { footerColumns: "shown" })).toBe(draw(node));
    }
  });

  it("never takes the canvas's answer into an exported page", () => {
    const regions = { header: [], content: [], footer: [footer([])] };
    const page = renderPage(regions, siteLibrary, { ...context, footerColumns: "shown" });

    expect(page.footer).toContain("Terms");
    expect(page.footer).toBe(renderPage(regions, siteLibrary, context).footer);
  });
});

describe("whether a Footer's columns show anything (footerColumnsOf)", () => {
  const of = (columns: readonly NodeDoc[], more: Partial<RenderContext> = {}) =>
    footerColumnsOf([footer(columns)], siteLibrary, { ...context, ...more });
  const menu: NodeDoc = { type: "MenuLinks", props: { id: "menu" } };
  const unknown: NodeDoc = { type: "FromANewerVersion", props: { id: "new" } };

  it("says nothing without a Footer", () => {
    expect(footerColumnsOf([], siteLibrary, context)).toBeUndefined();
  });

  it("counts what the site would show", () => {
    expect(of([])).toBe("none");
    expect(of([column([])])).toBe("none");
    expect(of([column([text("hours")])])).toBe("shown");
    expect(of([column([text("hours", { hidden: true })])])).toBe("none");
    expect(of([column([text("hours")], { hidden: true })])).toBe("none");
  });

  it("counts Menu links only on a site with a menu", () => {
    const navigation = [{ label: "Home", href: "index.html", current: true }];
    expect(of([column([menu])])).toBe("none");
    expect(of([column([menu])], { navigation })).toBe("shown");
  });

  it("passes over what a build leaves out, a column or an element in one", () => {
    expect(of([column([unknown])])).toBe("none");
    expect(of([column([unknown, text("hours")])])).toBe("shown");
    const odd = { type: "FromANewerVersion", props: { id: "odd", content: [text("hours")] } };
    expect(of([odd])).toBe("none");
  });

  // But for what a build leaves out, taken from the site before it draws.
  it("agrees with what the site draws", () => {
    for (const columns of [
      [],
      [column([])],
      [column([text("hours")])],
      [column([text("hours", { hidden: true })])],
      [column([menu])],
    ]) {
      const drawn = draw(footer(columns)).includes("site-footer-columns");
      expect(of(columns)).toBe(drawn ? "shown" : "none");
    }
  });
});
