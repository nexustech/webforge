import type { Meta, StoryObj } from "@storybook/react-vite";
import { smallLineComponents } from "./small-line.example.js";
import { SiteNodes } from "./stories/site-nodes.js";

// The small line (#1640), in the example section that has both its looks: over the title and under
// the button.
const meta = {
  title: "Site components/Small line",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The example section once for each of `each`'s values. */
const sections = (...each: readonly Readonly<Record<string, unknown>>[]): Story => ({
  args: {
    library: { components: smallLineComponents },
    nodes: each.map((values, index) => ({
      type: "SmallLines",
      props: { ...smallLineComponents.SmallLines.defaults, ...values, id: `small-lines-${index}` },
    })),
  },
});

/** On two of the page's surfaces, and a dark band, where the eyebrow is in the text's colour. */
export const OnThePage: Story = sections(
  { variant: "plain" },
  { variant: "raised" },
  { variant: "banner" },
);

/** On the same two in the reversed colours. */
export const Reversed: Story = sections(
  { variant: "plain", colors: "inverse" },
  { variant: "raised", colors: "inverse" },
);

/** Over a photo, under each overlay colour: neither line is faded or in the main colour. */
export const OverAPhoto: Story = sections(
  { variant: "picture", image: { mediaId: "photo" }, overlay: "80", overlayColor: "neutral" },
  { variant: "picture", image: { mediaId: "photo" }, overlay: "80", overlayColor: "base" },
);
