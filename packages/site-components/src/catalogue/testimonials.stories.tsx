import type { Meta, StoryObj } from "@storybook/react-vite";
import { runBehaviours } from "../stories/run-behaviours.js";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Testimonials",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three customers, each with the stories' photo. */
const ITEMS = [
  {
    quote: "The best sourdough in town, and they always remember our order.",
    name: "Priya Shah",
    role: "Regular customer",
  },
  {
    quote: "They fixed our boiler on a Sunday morning and were back to check on Monday.",
    name: "Tom Ellis",
    role: "Hightown",
  },
  {
    quote: "Friendly, quick and good value. We'll be back.",
    name: "Ana Costa",
    role: "Owner, Costa Florists",
  },
].map((item, index) => ({
  type: "Testimonial",
  props: { id: `testimonial-${index}`, ...item, photo: { mediaId: "photo" } },
}));

/** The Testimonials section in `variant`, with `props` over its own. */
const testimonials = (variant: string, props: Readonly<Record<string, unknown>> = {}): Story => ({
  args: {
    nodes: [
      {
        type: "Testimonials",
        props: {
          id: `testimonials-${variant}`,
          title: "What our customers say",
          items: ITEMS,
          variant,
          ...props,
        },
      },
    ],
  },
});

/** Cards, three to a row. */
export const Cards: Story = testimonials("cards");

/** Large quotes, one under another. */
export const LargeQuotes: Story = testimonials("large");

/** Each photo beside its quote, two to a row. */
export const PhotoBesideEachQuote: Story = testimonials("photos");

/** The text under the title, switched on (#1598). */
export const TextUnderTheTitle: Story = testimonials("cards", {
  showText: true,
  text: "<p>Families and small businesses we've worked with since 2015, in their own words.</p>",
});

/** The three customers with ratings: five stars, none given, and three. */
const RATED = ITEMS.map((item, index) => ({
  ...item,
  props: { ...item.props, rating: ["5", "none", "3"][index] ?? "none" },
}));
const OVERALL = { overallRating: "4.7", ratingLine: "from 120 reviews" };

/** Stars on some cards and not others, their quotes level; the overall rating and its line. */
export const Ratings: Story = testimonials("cards", { items: RATED, ...OVERALL });

/** Stars over each large quote, and an overall rating with no line. */
export const RatingsOnLargeQuotes: Story = testimonials("large", {
  items: RATED,
  overallRating: "5",
});

/** Stars over the quotes beside images, in the text's colour on a chosen Background. */
export const RatingsOnABackground: Story = testimonials("photos", {
  items: RATED,
  ...OVERALL,
  lookBackground: "primary",
});

const LONG_QUOTE =
  "They came out on a Sunday when nobody else would, had the boiler going again within the hour, and rang on the Monday to see that it was still warm. I've told the whole street about them.";
/** `count` customers, a long quote first and every `every`th. */
const many = (count: number, every = 3) =>
  Array.from({ length: count }, (_, index) => {
    const item = RATED[index % RATED.length];
    return {
      type: "Testimonial",
      props: {
        ...item?.props,
        id: `testimonial-${index}`,
        ...(index % every === 0 ? { quote: LONG_QUOTE } : {}),
      },
    };
  });

const strip = (story: Story): Story => ({ ...story, play: () => runBehaviours("carousel") });

/** One at a time, with its arrows and dots: a long quote, and as much room under a short one. */
export const OneAtATime: Story = strip(testimonials("single", { items: many(3), ...OVERALL }));

/** The same with twelve, and their dots under them, in reversed colours. */
export const OneAtATimeDotsUnder: Story = strip(
  testimonials("single", { items: many(12), dots: "under", colors: "inverse" }),
);

/** A wall: each card at its own height, in columns that don't line up across. */
export const Wall: Story = testimonials("wall", { items: many(9, 4), ...OVERALL });

/** Four in a wall: two columns, in the middle. */
export const WallOfFour: Story = testimonials("wall", { items: many(4) });

/** Two in a wall: a row, in the middle. */
export const WallOfTwo: Story = testimonials("wall", { items: many(2) });

/** Cards that take turns in the theme's three colours, a fourth starting again (#1571). */
export const CardsTakingTurns: Story = testimonials("cards", {
  items: many(4),
  cardColors: "turns",
});

/** A wall whose cards take turns, in their order down the columns. */
export const WallTakingTurns: Story = testimonials("wall", {
  items: many(9, 4),
  cardColors: "turns",
});
