import { siteTextFor } from "@webforge/i18n/site-text";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { drawnPage, pageOf, renderComponent, siteNode } from "./component-test-kit.test-helper.js";
import { hiddenFieldsOf } from "./hidden-fields.js";
import { ratingOf, ratingText } from "./ratings.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext } from "./schema.js";

// Star ratings (#1532, #1599): a testimonial's, a slide's and a section's overall one.

/** A page of markup, and an element of it. */
type Doc = ReturnType<typeof pageOf>;
type Found = ReturnType<Doc["querySelector"]>;

const inLanguage = (language: string): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  language,
  siteText: siteTextFor(language),
});

/** A Testimonials in `variant` with one testimonial rated `rating`, and `props` of its own. */
const testimonial = (
  variant: string,
  rating: unknown,
  props: Readonly<Record<string, unknown>> = {},
  context: RenderContext = inLanguage("en"),
) =>
  pageOf(
    renderComponent(
      "Testimonials",
      {
        variant,
        items: [{ type: "Testimonial", props: { id: "a", quote: "Lovely.", name: "Ana", rating } }],
        ...props,
      },
      context,
    ),
  );

/** How each star of `element`'s rating is drawn: "full", "half" or "empty". */
const starsOf = (element: Found | undefined) =>
  [...(element?.children ?? [])]
    .filter((child) => !child.classList.contains("sr-only"))
    .map((star) => {
      if (star.matches("svg")) return star.classList.contains("fill-current") ? "full" : "empty";
      // An outline, and the half that's filled over it.
      return star.querySelectorAll("svg").length === 2 ? "half" : "unknown";
    });

const spoken = (root: Doc) =>
  [...root.querySelectorAll(".sr-only")].filter((each) =>
    /out of|von|sur|de 5/.test(each.textContent),
  );

const LAYOUTS = ["cards", "large", "photos", "single", "wall"] as const;

describe("a testimonial's rating (#1532)", () => {
  it("is as many filled stars of five, read out once before the quote, in every layout", () => {
    for (const variant of LAYOUTS) {
      for (const rating of ["1", "4", "5"]) {
        const doc = testimonial(variant, rating);
        const [said, ...more] = spoken(doc);
        expect(said?.textContent, variant).toBe(`Rated ${rating} out of 5`);
        expect(more, variant).toEqual([]);
        const row = said?.parentElement;
        const full = Number(rating);
        expect(starsOf(row), variant).toEqual([
          ...Array.from({ length: full }, () => "full"),
          ...Array.from({ length: 5 - full }, () => "empty"),
        ]);
        for (const icon of row?.querySelectorAll("svg") ?? []) {
          expect(icon.getAttribute("aria-hidden"), variant).toBe("true");
        }
        const quote = doc.querySelector("blockquote");
        if (said === undefined || quote === null) throw new Error("No rating or quote");
        expect(said.compareDocumentPosition(quote) & 4, variant).toBe(4);
        expect(said.closest("figure"), variant).toBe(quote.closest("figure"));
      }
    }
  });

  it("draws nothing for None, for one never set, and for a value that is no rating", () => {
    for (const variant of LAYOUTS) {
      const never = testimonial(variant, undefined).documentElement.outerHTML;
      for (const rating of ["none", "", "0", "6", "lots", 4]) {
        expect(testimonial(variant, rating).documentElement.outerHTML, variant).toBe(never);
      }
    }
  });

  it("on a slide goes by its Carousel's own Background (#2979)", () => {
    const starsOn = (
      lookBackground: string | undefined,
      around: Readonly<Record<string, unknown>> = {},
    ) => {
      const slide = siteNode("CarouselSlide", { id: "slide", text: "Lovely.", rating: "5" });
      const carousel = siteNode("Carousel", {
        id: "strip",
        variant: "testimonials",
        slides: [slide],
        ...(lookBackground === undefined ? {} : { lookBackground }),
      });
      const [said, ...more] = spoken(
        drawnPage([siteNode("Section", { ...around, content: [carousel] })]),
      );
      expect(more).toEqual([]);
      return said?.parentElement?.className.split(" ").filter((name) => name.includes("primary"));
    };
    expect(starsOn(undefined)).toEqual(["text-primary"]);
    // Brand on Brand couldn't be seen.
    expect(starsOn("primary")).toEqual(["print:text-primary"]);
    // Its own surface covers a picture; a see-through one shows it, and its Page overlay (#3026).
    const over = { backgroundImage: { mediaId: "photo" }, overlayColor: "base", overlay: "80" };
    expect(starsOn("base-200", over)).toEqual(["text-primary"]);
    for (const own of [undefined, "base-200/80", "primary"]) {
      expect(starsOn(own, over), own).toEqual(["print:text-primary"]);
    }
  });

  it("is a testimonial slide's too, between its photo and its text, and no other slide's", () => {
    const slide = (variant: string) =>
      pageOf(
        renderComponent("Carousel", {
          variant,
          slides: [{ type: "CarouselSlide", props: { id: "s", text: "Lovely.", rating: "3" } }],
        }),
      );
    const figure = slide("testimonials").querySelector("figure");
    expect(starsOf(figure?.firstElementChild)).toEqual(["full", "full", "full", "empty", "empty"]);
    expect(figure?.children[1]?.textContent).toBe("Lovely.");
    for (const variant of ["images", "logos"]) {
      expect(spoken(slide(variant)), variant).toEqual([]);
    }
  });

  it("is in Brand where the page's own surface is behind it, and else in the text's colour (#2979)", () => {
    const rowIn = (variant: string, props: Readonly<Record<string, unknown>>) =>
      spoken(testimonial(variant, "4", props)).map((said) =>
        said.parentElement?.className.split(" ").filter((name) => name.includes("primary")),
      );
    const onBrand = { lookBackground: "primary" };
    const [brand, text] = [["text-primary"], ["print:text-primary"]];
    // A card is a surface of the page, whatever its section has behind it.
    for (const variant of ["cards", "wall"]) {
      expect(rowIn(variant, onBrand), variant).toEqual([brand]);
    }
    for (const variant of ["large", "photos", "single"]) {
      expect(rowIn(variant, {}), variant).toEqual([brand]);
      expect(rowIn(variant, { lookBackground: "base-200" }), variant).toEqual([brand]);
      expect(rowIn(variant, onBrand), variant).toEqual([text]);
    }
    // The overall rating is on the section, over the cards too.
    expect(rowIn("cards", { ...onBrand, overallRating: "4.7" })).toEqual([text, brand]);
    // Over a picture with a Page overlay, however strong: the picture shows through it (#3026).
    for (const overlay of ["0", "20", "60", "80"]) {
      const over = { backgroundImage: { mediaId: "photo" }, overlayColor: "base", overlay };
      for (const variant of ["cards", "wall"]) {
        expect(rowIn(variant, over), `${variant} at ${overlay}`).toEqual([brand]);
        expect(rowIn(variant, { ...over, overallRating: "4.7" })).toEqual([text, brand]);
      }
      for (const variant of ["large", "photos", "single"]) {
        expect(rowIn(variant, over), `${variant} at ${overlay}`).toEqual([text]);
      }
    }
  });
});

describe("a section's overall rating (#1599)", () => {
  const overall = (
    overallRating: string | undefined,
    ratingLine = "",
    context: RenderContext = inLanguage("en"),
  ) => testimonial("cards", "none", { overallRating, ratingLine }, context);
  /** The overall rating's own row, under the title. */
  const rowOf = (doc: Doc) =>
    doc.querySelector(".site-testimonials h2")?.parentElement?.nextElementSibling;

  it("fills to the nearest half star, and gives the number as set", () => {
    for (const [value, full, half] of [
      ["5", 5, false],
      ["4.9", 5, false],
      ["4.7", 4, true],
      ["4.3", 4, true],
      ["4.2", 4, false],
      ["1", 1, false],
    ] as const) {
      const row = rowOf(overall(value, "from 120 reviews"));
      const stars = starsOf(row?.firstElementChild);
      expect(
        stars.filter((star) => star === "full"),
        value,
      ).toHaveLength(full);
      expect(stars.includes("half"), value).toBe(half);
      const number = row?.querySelector("[aria-hidden=true]:not(svg)");
      expect(number?.textContent, value).toBe(value);
      expect(row?.lastElementChild?.textContent).toBe("from 120 reviews");
    }
  });

  it("is said and written in the site's language", () => {
    const german = rowOf(overall("4.7", "", inLanguage("de")));
    expect(german?.querySelector(".sr-only")?.textContent).toBe("Mit 4,7 von 5 bewertet");
    expect(german?.querySelector("[aria-hidden=true]:not(svg)")?.textContent).toBe("4,7");
    // A language the browser doesn't know, or none: as it's stored.
    expect([
      ratingText(4.7, undefined),
      ratingText(4.7, "not a language"),
      ratingText(5, "de"),
    ]).toEqual(["4.7", "4.7", "5"]);
  });

  it("can be a line with no rating, or a rating with no line, and is nothing with neither", () => {
    const line = rowOf(overall("none", "Loved by our regulars"));
    expect(line?.textContent).toBe("Loved by our regulars");
    expect(rowOf(overall("4.5"))?.textContent).toBe("Rated 4.5 out of 54.5");
    const none = overall(undefined).documentElement.outerHTML;
    expect(overall("none", "  ").documentElement.outerHTML).toBe(none);
    expect(none).toBe(testimonial("cards", undefined).documentElement.outerHTML);
  });

  it("claims nothing to search engines: a business can't mark up its own reviews", () => {
    const html = overall("4.9", "from 120 reviews").documentElement.outerHTML;
    expect(html).not.toMatch(/aggregateRating|ratingValue|itemprop|schema\.org/i);
  });
});

describe("the rating fields", () => {
  it("shows a slide's only in a Carousel of testimonials, the one that draws it", () => {
    const slide = siteLibrary.components.CarouselSlide;
    const { variant: layout } = siteLibrary.components.Carousel?.fields ?? {};
    if (slide === undefined || layout?.kind !== "select") throw new Error("No Carousel");
    const shown = layout.options.filter(
      ({ value: variant }) =>
        !hiddenFieldsOf(slide, slide.defaults, { type: "Carousel", values: { variant } }).has(
          "rating",
        ),
    );
    expect(shown.map(({ value }) => value)).toEqual(["testimonials"]);
  });

  it("are declared by what has them, each value a rating or None", () => {
    const declared = Object.entries(siteLibrary.components).flatMap(([type, def]) =>
      (def.ratings ?? []).map((name) => [type, name, def.fields[name]] as const),
    );
    expect(declared.map(([type, name]) => `${type}.${name}`).sort()).toEqual([
      "CarouselSlide.rating",
      "Testimonial.rating",
      "Testimonials.overallRating",
      "Testimonials.ratingLine",
    ]);
    for (const [type, name, field] of declared) {
      // The text beside the overall one.
      if (field?.kind === "text") continue;
      if (field?.kind !== "select") throw new Error(`${type}.${name} is no choice`);
      const [none, ...ratings] = field.options.map(({ value }) => value);
      expect(none).toBe("none");
      expect(siteLibrary.components[type]?.defaults[name]).toBe("none");
      expect(ratings.every((value) => ratingOf(value) !== undefined)).toBe(true);
      // Content, so Copy Style leaves it where it is.
      expect(field.group).toBe("content");
    }
    // In tenths from the most down, a whole one written as one.
    const [, , overall] = declared.find(([, name]) => name === "overallRating") ?? [];
    if (overall?.kind !== "select") throw new Error("No overall rating");
    const values = overall.options.map(({ value }) => value);
    expect(values).toHaveLength(42);
    expect(values.slice(0, 4)).toEqual(["none", "5", "4.9", "4.8"]);
    expect(values.at(-1)).toBe("1");
    expect(values).toContain("4");
  });
});
