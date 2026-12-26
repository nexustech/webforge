import type { Meta, StoryObj } from "@storybook/react-vite";
import { turningCardsComponents } from "./card-colours.example.js";
import { SiteNodes } from "./stories/site-nodes.js";

// Cards that take the theme's colours in turn (#1641), in the example section that has them, as an
// exported page draws them: the colours come from the row's classes in the site's stylesheet.
const meta = {
  title: "Site components/Turning cards",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

const TITLES = ["Bread", "Cakes", "Pastries", "Sandwiches", "Coffee"];

/** The example section with `values`, and a card for each of `cards`' values. */
const section = (
  values: Readonly<Record<string, unknown>>,
  cards: readonly Readonly<Record<string, unknown>>[],
): Story => ({
  args: {
    library: { components: turningCardsComponents },
    nodes: [
      {
        type: "TurningCards",
        props: {
          ...turningCardsComponents.TurningCards.defaults,
          ...values,
          id: "cards",
          items: cards.map((card, index) => ({
            type: "TurningCard",
            props: {
              ...turningCardsComponents.TurningCard.defaults,
              title: TITLES[index],
              ...card,
              id: `card-${index}`,
            },
          })),
        },
      },
    ],
  },
});

/** Five cards, the second standing out in reversed colours: the others take turns around it. */
export const OneLeftOut: Story = section({}, [{}, { featured: true }, {}, {}, {}]);

/** In a Reversed section, in the reversed colours' own three. */
export const Reversed: Story = section({ colors: "inverse" }, [{}, {}, {}]);

/** In the list layout they take no turns, and draw as cards do. */
export const NotTurning: Story = section({ variant: "list" }, [{}, {}, {}]);
