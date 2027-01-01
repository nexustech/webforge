import { t } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";
import { definitionOf, pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { siteLibrary } from "./index.js";

const acme: ResolvedImage = {
  src: "media/acme.png",
  sources: [],
  fallback: { type: "image/png", srcset: "media/acme.png 320w" },
  width: 320,
  height: 96,
  alt: "Acme Ltd",
};

/** What the export gives, with one logo in Media and another without alt text. */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "acme" ? acme : id === "plain" ? { ...acme, alt: "" } : null),
  href: (link) =>
    link.kind === "url" ? link.href : link.kind === "page" ? `${link.pageId}.html` : "#",
  navigation: [{ id: "about", label: "About us", href: "about.html", current: false }],
};

/** The same on the canvas, which shows where an image is still to be chosen. */
const canvas: RenderContext = { ...context, emptyImage: () => "" };

/** The Logos section with `props` over its defaults, as the export (or `on`) renders it. */
const render = (props: Record<string, unknown> = {}, on: RenderContext = context) =>
  renderComponent("Logos", props, on);

/** A logo with `props`. */
const logo = (id: string, props: Record<string, unknown> = {}) => ({
  type: "Logo",
  props: { id, ...props },
});

const website = { kind: "url", href: "https://www.acme.example/about" };

describe("the Logos section", () => {
  it("renders a title and four spaces for logos on the canvas, as the Add panel places it", () => {
    const doc = pageOf(render({}, canvas));

    expect(doc.querySelector(".site-logos h2")?.textContent).toBe(t("starter.logosTitle"));
    expect(doc.querySelectorAll(".site-logo")).toHaveLength(4);
    expect(doc.querySelector(".site-logo img")).toBeNull();
    expect(doc.querySelector(".site-logo a")).toBeNull();
  });

  it("exports nothing for a logo whose image isn't chosen, or has gone from Media (#404)", () => {
    const items = [
      logo("unchosen", { name: "Acme", link: website }),
      logo("gone", { image: { mediaId: "gone" } }),
      logo("shown", { image: { mediaId: "acme" } }),
    ];
    const doc = pageOf(render({ items }));

    expect(doc.querySelectorAll(".site-logo")).toHaveLength(1);
    expect(doc.querySelector(".site-logo img")?.getAttribute("alt")).toBe("Acme Ltd");
    expect(doc.querySelector("a")).toBeNull();
    expect(pageOf(render()).querySelector(".site-logo")).toBeNull();
  });

  it("lays its logos out in a row that wraps or in a grid of tiles", () => {
    const row = pageOf(
      render({ variant: "row", items: [logo("one", { image: { mediaId: "acme" } })] }),
    );
    const grid = pageOf(
      render({ variant: "grid", items: [logo("one", { image: { mediaId: "acme" } })] }),
    );

    expect(row.querySelector(".site-logo")?.parentElement?.className).toContain("flex-wrap");
    expect(row.querySelector(".site-logo")?.className).not.toContain("border");
    expect(grid.querySelector(".site-logo")?.parentElement?.className).toContain("md:grid-cols-4");
    expect(grid.querySelector(".site-logo")?.className).toContain("border");
  });

  it("lays them out in a strip its script runs, each once, as a Row is until then (#2093)", () => {
    const items = ["one", "two"].map((id) => logo(id, { image: { mediaId: "acme" } }));
    const strip = pageOf(render({ variant: "strip", speed: "medium", items }));
    const row = pageOf(render({ variant: "row", speed: "medium", items }));
    const list = (doc: ReturnType<typeof pageOf>) => doc.querySelector(".site-logo")?.parentElement;

    expect(list(strip)?.outerHTML).toBe(list(row)?.outerHTML);
    expect(list(strip)?.closest("[data-wf-strip]")?.getAttribute("data-least")).toBe("2");
    expect(strip.querySelector("[data-wf-strip-window]")?.hasAttribute("dir")).toBe(false);
    expect(row.querySelector("[data-wf-strip]")).toBeNull();
    const { behaviours, variantHides, fields } = definitionOf("Logos");
    const needs = (variant: string) =>
      typeof behaviours === "function" ? behaviours({ variant }) : behaviours;
    expect([needs("strip"), needs("row"), needs("grid")]).toEqual([["strip"], [], []]);
    expect(variantHides).toEqual({
      row: ["speed", "direction"],
      grid: ["speed", "direction"],
    });
    expect(fields.variant?.help).toBe(t("field.logosLayout.help"));
  });

  it("names a logo by its alt text here, else Media's, else the company's name", () => {
    const items = [
      logo("own", { image: { mediaId: "acme", alt: "Acme, our partner" } }),
      logo("media", { image: { mediaId: "acme" }, name: "Unused" }),
      logo("name", { image: { mediaId: "plain" }, name: " Acme " }),
    ];
    const images = [...pageOf(render({ items })).querySelectorAll(".site-logo img")];

    expect(images.map((each) => each.getAttribute("alt"))).toEqual([
      "Acme, our partner",
      "Acme Ltd",
      "Acme",
    ]);
  });

  it("links a logo with a link, which always has a name: else where it goes", () => {
    const items = [
      logo("named", { image: { mediaId: "plain" }, name: "Acme", link: website }),
      logo("host", { image: { mediaId: "plain" }, link: website }),
      logo("page", { image: { mediaId: "plain" }, link: { kind: "page", pageId: "about" } }),
      logo("email", {
        image: { mediaId: "plain" },
        link: { kind: "email", address: "hello@acme.example" },
      }),
      logo("phone", {
        image: { mediaId: "plain" },
        link: { kind: "phone", number: "01632 960000" },
      }),
      logo("off-menu", { image: { mediaId: "plain" }, link: { kind: "page", pageId: "terms" } }),
      logo("empty", { link: website }),
      logo("unlinked", { image: { mediaId: "plain" } }),
    ];
    const tiles = [...pageOf(render({ items }, canvas)).querySelectorAll(".site-logo")];

    expect(tiles.map((each) => each.tagName)).toEqual([
      ...["A", "A", "A", "A", "A", "A", "A"],
      "DIV",
    ]);
    expect(tiles[0]?.getAttribute("href")).toBe(website.href);
    expect(tiles.map((each) => each.querySelector("img")?.getAttribute("alt"))).toEqual([
      "Acme",
      "acme.example",
      "About us",
      "hello@acme.example",
      "01632 960000",
      t("siteText.logo"),
      undefined,
      "",
    ]);
    // On the canvas, a logo still to be chosen names its link in text only screen readers hear.
    expect(tiles[6]?.querySelector(".sr-only")?.textContent).toBe("acme.example");
  });

  it("gives each logo's row in the Edit panel the company's name to fill in", () => {
    expect(siteLibrary.components.Logo?.fields.name?.kind).toBe("text");
  });
});
