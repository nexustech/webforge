import { t } from "@webforge/i18n/components";
import { WALL_CLASS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { CARD_ROWS } from "../card-rows.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { siteLibrary } from "./index.js";

const photo: ResolvedImage = {
  src: "media/rosa.jpg",
  sources: [],
  fallback: { type: "image/jpeg", srcset: "media/rosa.jpg 400w" },
  width: 400,
  height: 400,
  alt: "Rosa at her counter",
};

/** What the export gives, with one photo in Media. */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "rosa" ? photo : null),
};

/** The Testimonials section with `props` over its defaults, as the export renders it. */
const render = (props: Record<string, unknown> = {}) =>
  renderComponent("Testimonials", props, context);

/** One testimonial with Rosa's photo, and `alt` for it if given. */
const withPhoto = (alt?: string) => [
  {
    type: "Testimonial",
    props: {
      id: "rosa",
      quote: "Best bread in town.",
      name: "Rosa",
      role: "Owner, Rosa's Bakery",
      photo: alt === undefined ? { mediaId: "rosa" } : { mediaId: "rosa", alt },
    },
  },
];

describe("the Testimonials section", () => {
  it("renders with its title and three testimonials, as the Add panel places it", () => {
    const doc = pageOf(render());

    expect(doc.querySelector(".site-testimonials h2")?.textContent).toBe(
      t("starter.testimonialsTitle"),
    );
    const items = doc.querySelectorAll("figure.site-testimonial");
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.querySelector("blockquote")?.textContent).toBe(t("starter.testimonialQuote"));
      expect(item.querySelector("figcaption")?.textContent).toBe(
        `${t("starter.testimonialName")}${t("starter.testimonialRole")}`,
      );
      // No photo yet: no image, and no empty space for one.
      expect(item.querySelector("img")).toBeNull();
    }
  });

  it("lays its testimonials out as cards, large quotes or a photo beside each", () => {
    const cards = pageOf(render({ variant: "cards" }));
    const large = pageOf(render({ variant: "large" }));
    const photos = pageOf(render({ variant: "photos" }));

    expect(cards.querySelector(".site-testimonial")?.className).toContain("bg-base-200");
    expect(cards.querySelector(".site-testimonial svg")).not.toBeNull();
    expect(large.querySelector(".site-testimonial blockquote")?.className).toContain("text-2xl");
    expect(large.querySelector(".grid")?.className).toContain("max-w-3xl");
    expect(photos.querySelector(".flex-wrap")?.className).toBe(CARD_ROWS.twoGap10);
    expect(photos.querySelector(".site-testimonial")?.className).toContain("items-start");
  });

  it("shows a photo with its alt text here, else Media's", () => {
    const own = pageOf(render({ items: withPhoto("Rosa smiling") }));
    const media = pageOf(render({ items: withPhoto() }));

    expect(own.querySelector(".site-testimonial img")?.getAttribute("alt")).toBe("Rosa smiling");
    expect(media.querySelector(".site-testimonial img")?.getAttribute("alt")).toBe(
      "Rosa at her counter",
    );
  });

  it("shows nothing for a photo no longer in Media", () => {
    const doc = pageOf(
      render({
        items: [
          {
            type: "Testimonial",
            props: { id: "gone", quote: "Lovely.", name: "Sam", photo: { mediaId: "gone" } },
          },
        ],
      }),
    );

    expect(doc.querySelector(".site-testimonial img")).toBeNull();
    expect(doc.querySelector(".site-testimonial blockquote")?.textContent).toBe("Lovely.");
  });

  it("draws its text under the title only while the switch is on, in every layout (#1598)", () => {
    const text = "<p>Families we've worked with since 2015.</p>";
    for (const variant of ["cards", "large", "photos"]) {
      const off = render({ variant });
      expect(render({ variant, text }), variant).toBe(off);
      const on = pageOf(render({ variant, text, showText: true }));
      const header = on.querySelector(".site-testimonials h2")?.parentElement;
      // Centred, at a readable width, as Features' and Pricing's.
      expect(header?.className, variant).toBe("mx-auto max-w-3xl text-center");
      expect(header?.textContent, variant).toContain("since 2015");
    }
    // As a section saved before it had the text draws its title.
    const before = pageOf(render({ showText: undefined, text: undefined }));
    const title = before.querySelector(".site-testimonials h2")?.parentElement;
    expect(title?.className).toBe("text-center");
    expect(title?.children).toHaveLength(1);
  });

  it("shows one at a time in a strip, named by the title, each testimonial a slide (#1597)", () => {
    const said = ["First.", "Second."].map((quote, index) => ({
      type: "Testimonial",
      props: { id: `said-${index}`, quote, name: "Sam", rating: "4" },
    }));
    const doc = pageOf(render({ variant: "single", items: said, hover: "lift" }));
    const strip = doc.querySelector(".site-testimonials section.site-carousel");
    expect(strip?.getAttribute("aria-label")).toBe(t("starter.testimonialsTitle"));
    const slides = [...(strip?.querySelector("[data-wf-carousel-track]")?.children ?? [])];
    expect(slides.map((slide) => slide.querySelector("blockquote")?.textContent)).toEqual([
      "First.",
      "Second.",
    ]);
    for (const slide of slides) {
      expect(slide.children).toHaveLength(1);
      // The strip would cut a card that lifts, so it has no hover, whatever is stored.
      expect(slide.querySelector(".site-testimonial")?.className).not.toContain("hover:");
      expect(slide.querySelector(".text-center > div:first-child .sr-only")).not.toBeNull();
    }
    // Its dots above the slides unless set: in the arrows' row.
    expect(strip?.querySelector("[data-wf-carousel-controls] [role=group]")).not.toBeNull();
    const off = pageOf(render({ variant: "single", dots: "none" }));
    expect(off.querySelector("[data-wf-carousel-dots]")).toBeNull();
    // With no title, in the site's own word: a region with no name is no landmark.
    const untitled = pageOf(render({ variant: "single", title: " " }));
    expect(untitled.querySelector(".site-carousel")?.getAttribute("aria-label")).toBe(
      "Testimonials",
    );
  });

  it("sends the slides' script only where they show one at a time, and hides what has no use", () => {
    const def = siteLibrary.components.Testimonials;
    if (def === undefined) throw new Error("No Testimonials");
    const { behaviours } = def;
    if (typeof behaviours !== "function") throw new Error("Not by its values");
    const { variant: layout } = def.fields;
    if (layout?.kind !== "select") throw new Error("No layouts");
    // In its own words, not a Carousel's.
    const { dots } = def.fields;
    expect(dots !== undefined && "help" in dots ? dots.help : "").toMatch(/testimonial/);
    // From the setting, as `variantHides` leaves out a layout that hides nothing.
    const layouts = layout.options.map(({ value }) => value);
    expect(layouts.filter((variant) => behaviours({ variant }).length > 0)).toEqual(["single"]);
    expect(layouts.filter((variant) => !def.variantHides?.[variant]?.includes("dots"))).toEqual([
      "single",
    ]);
    expect(layouts.filter((variant) => def.variantHides?.[variant]?.includes("hover"))).toEqual([
      "single",
    ]);
  });

  it("lays a wall out as rows until the theme's stylesheet gives it columns (#1601)", () => {
    const doc = pageOf(render({ variant: "wall", items: withPhoto() }));
    const wall = doc.querySelector(`.${WALL_CLASS}`);
    expect(wall?.className).toContain("items-start");
    expect(wall?.querySelector(":scope > .site-testimonial")?.className).toContain("bg-base-200");
  });

  it("casts a shadow under every testimonial when the section says so, and none unless it does", () => {
    const plain = pageOf(render());
    const shadowed = pageOf(render({ hover: "shadow" }));

    expect(plain.querySelector(".site-testimonial")?.className).not.toContain("hover:");
    for (const item of shadowed.querySelectorAll(".site-testimonial")) {
      expect(item.className).toContain("hover:shadow-(--wf-hover-shadow)");
    }
  });
});
