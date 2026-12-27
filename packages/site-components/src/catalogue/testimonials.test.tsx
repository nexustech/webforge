import { t } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";
import { CARD_ROWS } from "../card-rows.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";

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

  it("casts a shadow under every testimonial when the section says so, and none unless it does", () => {
    const plain = pageOf(render());
    const shadowed = pageOf(render({ hover: "shadow" }));

    expect(plain.querySelector(".site-testimonial")?.className).not.toContain("hover:");
    for (const item of shadowed.querySelectorAll(".site-testimonial")) {
      expect(item.className).toContain("hover:shadow-(--wf-hover-shadow)");
    }
  });
});
