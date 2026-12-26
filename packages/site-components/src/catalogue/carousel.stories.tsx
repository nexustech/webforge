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

/** A Carousel of `slides` in `variant`'s layout, set in a Section as on a page. */
const carousel = (variant: string, label: string, slides: Record<string, unknown>[]) => [
  {
    type: "Section",
    props: {
      id: "section",
      contentWidth: "medium",
      content: [
        {
          type: "Carousel",
          props: {
            id: `carousel-${variant}`,
            label,
            variant,
            slides: slides.map((props, index) => ({
              type: "CarouselSlide",
              props: { id: `slide-${index + 1}`, name: "", text: "", ...props },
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
    nodes: ["above", "under"].map((dots) => ({
      type: "Section",
      props: {
        id: `section-${dots}`,
        contentWidth: "medium",
        ...section,
        content: [
          {
            type: "Carousel",
            props: {
              id: `carousel-${dots}`,
              label: `Dots ${dots} the slides`,
              variant,
              dots,
              slides: slides.map((props, index) => ({
                type: "CarouselSlide",
                props: { id: `${dots}-${index + 1}`, name: "", text: "", ...props },
              })),
            },
          },
        ],
      },
    })),
  },
  play: () => runBehaviours("carousel"),
});

const CAKES = [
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
    nodes: [
      {
        type: "Section",
        props: {
          id: "section",
          contentWidth: "medium",
          content: [
            {
              type: "Carousel",
              props: {
                id: "carousel-fading",
                label: "Our bakery",
                variant: "images",
                dots: "under",
                change: "fade",
                slides: [CAKES[1], CAKES[0], CAKES[2]].map((props, index) => ({
                  type: "CarouselSlide",
                  props: { id: `slide-${index + 1}`, name: "", ...props },
                })),
              },
            },
          ],
        },
      },
    ],
  },
  play: async ({ canvasElement }) => {
    runBehaviours("carousel");
    await fireEvent.click(within(canvasElement).getByRole("button", { name: "Next slide" }));
  },
};
