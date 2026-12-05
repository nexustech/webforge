import type { Meta, StoryObj } from "@storybook/react-vite";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Gallery",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

const CAPTIONS = [
  "Sourdough loaves",
  "The oven at dawn",
  "Birthday cakes",
  "Our counter",
  "Cinnamon buns",
  "The shop window",
];

/**
 * A Gallery of six images in `variant`'s layout, captions under the first three, with `settings`
 * (#1531: across, shape, gap) where given.
 */
const gallery = (variant: string, settings: Record<string, string> = {}) => [
  {
    type: "Gallery",
    props: {
      id: `gallery-${variant}`,
      title: "Our work",
      variant,
      ...settings,
      images: CAPTIONS.map((alt, index) => ({
        type: "GalleryImage",
        props: {
          id: `image-${index + 1}`,
          image: { mediaId: "photo", alt },
          caption: index < 3 ? alt : "",
        },
      })),
    },
  },
];

/** Square crops in a grid (2.7a). Each image opens larger in the lightbox. */
export const Grid: Story = { args: { nodes: gallery("grid") } };

/** Each image its own shape, in columns (2.7a). */
export const Masonry: Story = { args: { nodes: gallery("masonry") } };

/** The first image large, the rest beside and under it (2.7a). */
export const Featured: Story = { args: { nodes: gallery("featured") } };

// Images across (#1531, CP-1): two and six on a wide page, beside the four above. A phone shows
// two whatever it's set to, and a tablet at most three.

/** Grid, two across. */
export const GridTwoAcross: Story = { args: { nodes: gallery("grid", { across: "2" }) } };

/** Grid, six across. */
export const GridSixAcross: Story = { args: { nodes: gallery("grid", { across: "6" }) } };

/** Natural shapes, two across. */
export const MasonryTwoAcross: Story = { args: { nodes: gallery("masonry", { across: "2" }) } };

/** Natural shapes, six across. */
export const MasonrySixAcross: Story = { args: { nodes: gallery("masonry", { across: "6" }) } };

/** First image large, two across: the first image as wide as the gallery. */
export const FeaturedTwoAcross: Story = { args: { nodes: gallery("featured", { across: "2" }) } };

/** First image large, six across. */
export const FeaturedSixAcross: Story = { args: { nodes: gallery("featured", { across: "6" }) } };

// Space between images (#1531): None and Medium, beside the Small above.

/** No space between the images. */
export const GridNoSpace: Story = { args: { nodes: gallery("grid", { gap: "none" }) } };

/** Medium space between the images. */
export const GridMediumSpace: Story = { args: { nodes: gallery("grid", { gap: "medium" }) } };

/** One shape for every image (#1531): wide, 16:9, each cut around its focal point. */
export const GridWideShape: Story = { args: { nodes: gallery("grid", { shape: "wide" }) } };
