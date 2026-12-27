import { expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { ResolvedImage } from "./schema.js";

// A Carousel with neither dots nor fading set, in each layout, playing by itself or not. Written on
// main's code before its frame and pause button were lifted out (#1646): every line must stay as it
// was, as a site made before those settings must (#1543). Two classes have changed on purpose since:
// the strip is `relative`, so a hidden logo's name can't widen the page (#2973), and a logo's share
// of the strip allows for the gaps, so none is cut (#2981).

const LAYOUTS = ["images", "testimonials", "logos"] as const;

const PHOTO: ResolvedImage = {
  src: "media/bread.jpg",
  sources: [],
  fallback: { type: "image/jpeg", srcset: "media/bread.jpg 800w" },
  width: 800,
  height: 600,
  alt: "Bread",
};

const slides = [
  {
    type: "CarouselSlide",
    props: { id: "a", image: { mediaId: "photo" }, text: "Fresh every morning.", name: "Sam" },
  },
  { type: "CarouselSlide", props: { id: "b", text: "Cakes to order.", name: "" } },
];

const PROPS: Readonly<Record<string, Record<string, unknown>>> = {
  "with a name": { label: "Our bakery" },
  "playing, with space outside and no name": {
    label: "",
    autoplay: true,
    interval: "5",
    margin: { top: "l", bottom: "s" },
  },
  // Both go on its root element, which a component drawn there would hide from them (#1646).
  "with an Appearance and Advanced options": {
    label: "Our bakery",
    lookBackground: "primary",
    lookShadow: "small",
    advanced: { className: "my-own", anchorId: "gallery", attributes: { title: "Cakes" } },
  },
};

it("draws a Carousel as it did before its frame was shared", async () => {
  const context = {
    ...EDITOR_RENDER_CONTEXT,
    image: () => PHOTO,
  };
  const out = LAYOUTS.flatMap((variant) =>
    Object.entries(PROPS).flatMap(([name, props]) => [
      `=== ${variant}, ${name}`,
      renderComponent("Carousel", { variant, slides, ...props }, context).replaceAll("><", ">\n<"),
    ]),
  );
  await expect(`${out.join("\n")}\n`).toMatchFileSnapshot("../test/golden/carousel.html");
});
