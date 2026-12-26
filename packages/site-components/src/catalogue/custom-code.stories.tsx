import type { Meta, StoryObj } from "@storybook/react-vite";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Custom Code",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

// As the editor shows Custom Code: sanitised (its script gone) and labelled. The export writes it
// as it is.

/** Custom Code in a Section: the person's own HTML, with a script that doesn't run here. */
export const CustomCode: Story = {
  args: {
    nodes: [
      {
        type: "Section",
        props: {
          id: "section",
          contentWidth: "medium",
          content: [
            {
              type: "CustomCode",
              props: {
                id: "custom",
                code: '<div class="rounded-box bg-accent p-4 text-accent-content"><strong>Sale:</strong> 20% off cakes this week.</div><script>console.log("not in the editor")</script>',
              },
            },
          ],
        },
      },
    ],
  },
};

/**
 * A drawing with everything that decides its look (#2833, #2892): a linear and a radial gradient,
 * a gradient set in a style whose colours come from another, a dashed line, and text centred on
 * its place. The second square's clip isn't kept, so it shows uncut, and nothing over it.
 */
const DRAWING = `<svg viewBox="0 0 320 110" width="320" role="img" aria-label="A drawing">
  <defs>
    <linearGradient id="sunset"><stop offset="0" stop-color="#f97316"/><stop offset="1" stop-color="#db2777"/></linearGradient>
    <linearGradient id="stripes" href="#sunset" x2="0.25" spreadMethod="reflect"/>
    <radialGradient id="ball" fx="0.3" fy="0.3"><stop offset="0" stop-color="#e0f2fe"/><stop offset="1" stop-color="#0369a1"/></radialGradient>
    <clipPath id="round" clipPathUnits="objectBoundingBox"><circle cx="0.5" cy="0.5" r="0.5"/></clipPath>
  </defs>
  <rect x="10" y="10" width="60" height="60" fill="url(#sunset)"/>
  <rect x="90" y="10" width="60" height="60" fill="url(#ball)" clip-path="url(#round)"/>
  <rect x="170" y="10" width="140" height="60" style="fill:url(#stripes);stroke:#7c2d12"/>
  <path d="M10 85H310" stroke="#0369a1" stroke-width="3" stroke-dasharray="12 6"/>
  <text x="160" y="104" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">Rosa’s Bakery</text>
</svg>`;

/** Custom Code holding a drawing, as the editor shows it: right but for the clip. */
export const CustomCodeDrawing: Story = {
  args: {
    nodes: [
      {
        type: "Section",
        props: {
          id: "section",
          contentWidth: "medium",
          content: [{ type: "CustomCode", props: { id: "custom", code: DRAWING } }],
        },
      },
    ],
  },
};

/** Custom Code before its HTML is written: where to write it. */
export const CustomCodeEmpty: Story = {
  args: {
    nodes: [
      {
        type: "Section",
        props: {
          id: "section",
          contentWidth: "medium",
          content: [{ type: "CustomCode", props: { id: "custom", code: "" } }],
        },
      },
    ],
  },
};
