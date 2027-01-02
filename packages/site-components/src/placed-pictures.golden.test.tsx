import { describe, expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext, ResolvedImage } from "./schema.js";

// What the six components that draw a media field's picture with the shared pieces give, in each
// layout and state, with the canvas's picture and with the export's (#1642): Testimonials, Team and
// Carousel's slide draw it with `PlacedPicture`; the Buy button, Image & text and the Hero, which
// lay out the rest by whether there is one, with `pictureToDraw`. Written on main's code before
// the move, every line must stay as it was. That the export warns once for a picture gone from
// Media, the pipeline's build test holds.

/** Rosa's photo as the export resolves it: cut already, WebP with a JPEG fallback. */
const EXPORTED: ResolvedImage = {
  src: "media/rosa-800.jpg",
  sources: [{ type: "image/webp", srcset: "media/rosa-400.webp 400w, media/rosa-800.webp 800w" }],
  fallback: { type: "image/jpeg", srcset: "media/rosa-400.jpg 400w, media/rosa-800.jpg 800w" },
  width: 800,
  height: 600,
  alt: "Rosa at her counter",
};

/** The same photo on the canvas: the uncut original, its crop alone shown, around its focal point. */
const ON_CANVAS: ResolvedImage = {
  ...EXPORTED,
  width: 600,
  objectViewBox: "inset(0% 25% 0% 0%)",
  objectPosition: "30% 40%",
};

/** Media with Rosa's photo in it; any other picture has gone from it. */
const withRosa = (image: ResolvedImage) => (id: string) => (id === "rosa" ? image : null);

/**
 * The render contexts each case is drawn in. Both are the editor's context, links and settings
 * left as they are, with the picture that differs: the export's (cut already, no inline crop) and
 * the canvas's (its crop drawn inline, and `emptyImage` set, as the canvas has it).
 */
const CONTEXTS: Readonly<Record<string, RenderContext>> = {
  "export's picture": { ...EDITOR_RENDER_CONTEXT, image: withRosa(EXPORTED) },
  canvas: {
    ...EDITOR_RENDER_CONTEXT,
    image: withRosa(ON_CANVAS),
    emptyImage: () => <span className="canvas-empty-image" />,
  },
};

/** Each state a placed picture can be in, by the field's value. */
const STATES: Readonly<Record<string, unknown>> = {
  ownAlt: { mediaId: "rosa", alt: "Rosa, smiling" },
  mediaAlt: { mediaId: "rosa" },
  decorative: { mediaId: "rosa", alt: "" },
  none: undefined,
  gone: { mediaId: "gone", alt: "Was here" },
};

/** One child per state, its picture in `field`, with `props` beside it. */
const children = (type: string, field: string, props: Record<string, unknown>) =>
  Object.entries(STATES).map(([state, value]) => ({
    type,
    props: { id: `${type}-${state}`, ...props, ...(value === undefined ? {} : { [field]: value }) },
  }));

/** Every case: a heading line, then the component's HTML a tag to a line. */
function cases(): string[] {
  const out: string[] = [];
  const add = (name: string, type: string, props: Record<string, unknown>) => {
    for (const [where, context] of Object.entries(CONTEXTS)) {
      const html = renderComponent(type, props, context).replaceAll("><", ">\n<");
      out.push(`=== ${name}, ${where}`, html, "");
    }
  };
  for (const variant of ["cards", "large", "photos"])
    add(`Testimonials ${variant}`, "Testimonials", {
      variant,
      items: children("Testimonial", "photo", {
        quote: "Best bread.",
        name: "Rosa",
        role: "Baker",
      }),
    });
  for (const variant of ["cards", "round", "list"])
    add(`Team ${variant}`, "Team", {
      variant,
      items: children("TeamMember", "photo", { name: "Rosa", role: "Baker", text: "<p>Hi.</p>" }),
    });
  for (const variant of ["images", "testimonials", "logos"])
    add(`Carousel ${variant}`, "Carousel", {
      variant,
      slides: children("CarouselSlide", "image", { text: "Best bread.", name: "Rosa" }),
    });
  for (const [state, image] of Object.entries(STATES))
    add(`BuyButton ${state}`, "BuyButton", {
      label: "Loaf",
      price: "£3",
      link: "https://pay.example.com/loaf",
      ...(image === undefined ? {} : { image }),
    });
  for (const variant of ["split", "centred", "background", "minimal"])
    for (const [state, image] of Object.entries(STATES))
      add(`Hero ${variant} ${state}`, "Hero", {
        variant,
        ...(image === undefined ? {} : { image }),
      });
  for (const variant of ["imageRight", "imageLeft"])
    for (const [state, image] of Object.entries(STATES))
      add(`TextImage ${variant} ${state}`, "TextImage", {
        variant,
        ...(image === undefined ? {} : { image }),
      });
  return out;
}

describe("a placed picture drawn as it is (#1642)", () => {
  it("draws as it did in every layout, state and context", async () => {
    await expect(`${cases().join("\n")}\n`).toMatchFileSnapshot(
      "../test/golden/placed-pictures.html",
    );
  });
});
