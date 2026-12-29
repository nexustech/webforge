import type { Meta, StoryObj } from "@storybook/react-vite";
import { fireEvent, within } from "storybook/test";
import { runBehaviours } from "../stories/run-behaviours.js";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Carousel",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A Carousel of `slides` in `variant`'s layout, set in a Section as on a page; `props` and `section` add to theirs. */
const carousel = (
  variant: string,
  label: string,
  slides: readonly Record<string, unknown>[],
  props: Record<string, unknown> = {},
  section: Record<string, unknown> = {},
) => [
  {
    type: "Section",
    props: {
      id: "section",
      contentWidth: "medium",
      ...section,
      content: [
        {
          type: "Carousel",
          props: {
            id: `carousel-${variant}`,
            label,
            variant,
            ...props,
            slides: slides.map((slide, index) => ({
              type: "CarouselSlide",
              props: { id: `slide-${index + 1}`, name: "", text: "", ...slide },
            })),
          },
        },
      ],
    },
  },
];

/** Large images, each with a caption (2.10). Without its script, the strip swipes and scrolls. */
export const Images: Story = {
  args: {
    nodes: carousel("images", "Our bakery", [
      { image: { mediaId: "photo", alt: "Loaves on the counter" }, text: "Fresh every morning." },
      { image: { mediaId: "photo", alt: "Cakes in the window" }, text: "Cakes to order." },
      { image: { mediaId: "photo", alt: "The shop at night" }, text: "Open until 6pm." },
    ]),
  },
};

/** Quotes from customers, with their names and photos (2.10). */
export const Testimonials: Story = {
  args: {
    nodes: carousel("testimonials", "What customers say", [
      {
        image: { mediaId: "photo", alt: "" },
        text: "The best sourdough in Hightown, and the friendliest welcome.",
        name: "Sam Patel",
      },
      { text: "They made our wedding cake. Everyone asked where it came from.", name: "Ana Ruiz" },
    ]),
  },
};

/** Logos, several in view at once (2.10). */
export const Logos: Story = {
  args: {
    nodes: carousel(
      "logos",
      "As seen in",
      ["Hightown Herald", "Bake Weekly", "Food Guide", "City Radio", "The Market"].map((name) => ({
        image: { mediaId: "photo", alt: name },
        name,
      })),
    ),
  },
};

/** The Carousel twice, once with its dots above the slides and once with them under (#1543). */
const withDots = (
  variant: string,
  slides: readonly Record<string, unknown>[],
  section: Record<string, unknown> = {},
): Story => ({
  args: {
    nodes: ["above", "under"].flatMap((dots) =>
      carousel(
        variant,
        `Dots ${dots} the slides`,
        slides.map((slide, index) => ({ id: `${dots}-${index + 1}`, ...slide })),
        { id: `carousel-${dots}`, dots },
        { id: `section-${dots}`, ...section },
      ),
    ),
  },
  play: () => runBehaviours("carousel"),
});

const CAKES: readonly [Record<string, unknown>, Record<string, unknown>, Record<string, unknown>] =
  [
    { image: { mediaId: "landscape", alt: "The hills behind the bakery" }, text: "Our view." },
    { image: { mediaId: "photo", alt: "Cakes in the window" }, text: "Cakes to order." },
    { image: { mediaId: "photo", alt: "The shop at night" }, text: "Open until 6pm." },
  ];

/** Dots, a slide each, with the first marked by its shape as well as its colour (#1543). */
export const ImagesWithDots: Story = withDots("images", CAKES);

/** Dots under and above quotes, in reversed colours, which the dots follow (#1543). */
export const TestimonialsWithDots: Story = withDots(
  "testimonials",
  [
    { text: "The best sourdough in Hightown, and the friendliest welcome.", name: "Sam Patel" },
    { text: "They made our wedding cake. Everyone asked where it came from.", name: "Ana Ruiz" },
  ],
  { colors: "inverse" },
);

/** Testimonials with stars, on some slides only (#1532). */
export const TestimonialsWithRatings: Story = withDots("testimonials", [
  { text: "The best sourdough in Hightown.", name: "Sam Patel", rating: "5" },
  { text: "They made our wedding cake.", name: "Ana Ruiz" },
]);

/** Dots, one for each page of logos: three with four in view, five on a phone (#1543). */
export const LogosWithDots: Story = withDots(
  "logos",
  Array.from({ length: 10 }, (_, index) => ({
    image: { mediaId: "logo", alt: `Client ${index + 1}` },
    name: `Client ${index + 1}`,
  })),
);

/** One that fades, on its second slide: in the first one's place, its dot marked (#1543). */
export const Fading: Story = {
  args: {
    nodes: carousel("images", "Our bakery", [CAKES[1], CAKES[0], CAKES[2]], {
      id: "carousel-fading",
      dots: "under",
      change: "fade",
    }),
  },
  play: async ({ canvasElement }) => {
    runBehaviours("carousel");
    await fireEvent.click(within(canvasElement).getByRole("button", { name: "Next slide" }));
  },
};

/** Set from right to left: the next slide is on the left, and the arrows point to theirs (#2984). */
export const RightToLeft: Story = {
  args: {
    nodes: carousel("images", "Our bakery", CAKES, {
      id: "carousel-right-to-left",
      dots: "above",
      advanced: { attributes: { dir: "rtl" } },
    }),
  },
  play: () => runBehaviours("carousel"),
};
