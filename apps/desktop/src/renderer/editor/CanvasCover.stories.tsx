import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { expect, userEvent, within } from "storybook/test";
import { CanvasCover } from "./CanvasCover.js";
import { createSiteCssStatus } from "./site-css.js";

// The canvas's cover (#1013, #1167): over the canvas while a site opens, saying so once it has
// taken more than half a second, and saying so if the site's styles fail for good (#2595).

const meta = {
  title: "Editor/CanvasCover",
  component: CanvasCover,
  decorators: [
    (Story) => (
      <div style={{ position: "relative", height: 320 }}>
        <Story />
      </div>
    ),
  ],
  args: { engine: null, status: createSiteCssStatus() },
} satisfies Meta<typeof CanvasCover>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A site still opening after half a second: "Opening your site…", with a spinner. */
export const Opening: Story = {
  play: async ({ canvasElement }) => {
    for (let tries = 0; tries < 50; tries++) {
      if (canvasElement.textContent?.includes(t("canvas.opening"))) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("The cover never said the site is opening");
  },
};

/**
 * The site's styles failed after every try (#2595): what went wrong, and Try Again, over a canvas
 * as large as the app's smallest window leaves it.
 */
export const StylesFailed: Story = {
  tags: ["short-window"],
  decorators: [
    (Story) => (
      <div style={{ position: "relative", height: "100vh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    status: (() => {
      const status = createSiteCssStatus();
      status.failed.setState(true, true);
      return status;
    })(),
  },
  play: async ({ canvasElement, args }) => {
    const retried: string[] = [];
    // Left connected: disconnecting clears `failed`, which would take the state off the screenshot.
    args.status.connect(() => retried.push("again"));
    const cover = within(canvasElement);
    await expect(cover.getByRole("alert")).toHaveTextContent(t("canvas.stylesFailed.message"));
    await userEvent.click(cover.getByRole("button", { name: t("canvas.stylesFailed.retry") }));
    await expect(retried).toEqual(["again"]);
  },
};
