import { expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { ResolvedImage } from "./schema.js";

// Testimonials and a Carousel of testimonials with none of the options they gained in #1532, #1597,
// #1599 and #1601 set: in each layout they had, in both colours, and with each thing behind them
// that changes what a mark can be read on. Written on main's code before the first of them: every
// line must stay as it was, as a site saved before those options must draw the same page. The one
// thing changed since, for every site: beside a photo, the photo keeps its shape and a long word
// breaks (#3034).

const PHOTO: ResolvedImage = {
  src: "media/ana.jpg",
  sources: [],
  fallback: { type: "image/jpeg", srcset: "media/ana.jpg 800w" },
  width: 800,
  height: 600,
  alt: "Ana",
};

const context = { ...EDITOR_RENDER_CONTEXT, image: () => PHOTO };

const WORDS = [
  { quote: "Always on time.", name: "Ana", role: "Regular customer", photo: { mediaId: "ana" } },
  { quote: "Friendly, quick and good value.", name: "Tom", role: "" },
  { quote: "", name: "", role: "" },
];

/** What a section can have behind its testimonials, or set for their text. */
const GROUNDS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "on the page": {},
  "in the reversed colours": { colors: "inverse" },
  "with a Text colour": { lookColor: "accent" },
  "on a Background": { lookBackground: "primary" },
  "on a gradient": {
    lookBackground: "primary",
    lookGradientDirection: "toRight",
    lookGradientFrom: "primary",
    lookGradientTo: "accent",
  },
  "over a picture": { backgroundImage: { mediaId: "ana" } },
  "with cards that lift": { hover: "lift" },
};

const lines = (html: string) => html.replaceAll("><", ">\n<");

it("draws Testimonials as it did before a testimonial had a rating", async () => {
  const items = WORDS.map((props, index) => ({
    type: "Testimonial",
    props: { id: `said-${index}`, ...props },
  }));
  const out = ["cards", "large", "photos"].flatMap((variant) =>
    Object.entries(GROUNDS).flatMap(([name, props]) => [
      `=== ${variant}, ${name}`,
      lines(renderComponent("Testimonials", { variant, items, ...props }, context)),
    ]),
  );
  await expect(`${out.join("\n")}\n`).toMatchFileSnapshot("../test/golden/testimonials.html");
});

it("draws a Carousel of testimonials as it did before a slide had a rating", async () => {
  const slides = WORDS.map(({ quote, name, photo }, index) => ({
    type: "CarouselSlide",
    props: { id: `slide-${index}`, text: quote, name, image: photo },
  }));
  const out = ["none", "above", "under"].flatMap((dots) => [
    `=== dots ${dots}`,
    lines(
      renderComponent(
        "Carousel",
        { variant: "testimonials", label: "Kind words", slides, dots },
        context,
      ),
    ),
  ]);
  await expect(`${out.join("\n")}\n`).toMatchFileSnapshot(
    "../test/golden/carousel-testimonials.html",
  );
});
