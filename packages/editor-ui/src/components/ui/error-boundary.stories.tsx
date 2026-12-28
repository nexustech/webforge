import type { Meta, StoryObj } from "@storybook/react-vite";
import { ErrorFallback } from "./error-boundary.js";

const meta = {
  title: "Base/ErrorFallback",
  component: ErrorFallback,
  parameters: { layout: "centered" },
  args: {
    message: "Something went wrong in this panel. Your work is saved.",
    actionLabel: "Reload panel",
    onAction: () => undefined,
  },
} satisfies Meta<typeof ErrorFallback>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A panel that threw while rendering, in its tab. */
export const Panel: Story = {
  decorators: [
    (Story) => (
      <div className="h-64 w-72 border border-border">
        <Story />
      </div>
    ),
  ],
};

/** A toolbar that threw, in its place on one line, at the least room the canvas toolbar has. */
export const Toolbar: Story = {
  args: {
    message: "The zoom and page buttons stopped working. Reload them.",
    actionLabel: "Reload",
    line: true,
  },
  decorators: [
    (Story) => (
      <div className="h-9 w-[439px] bg-toolbar text-foreground">
        <Story />
      </div>
    ),
  ],
};
