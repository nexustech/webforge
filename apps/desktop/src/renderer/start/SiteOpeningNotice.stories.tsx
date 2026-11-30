import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS, TooltipProvider } from "@webforge/editor-ui";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { TitleBar } from "../shell/TitleBar.js";
import { endSiteOpening, openSiteWith } from "./open-site.js";
import { SiteOpeningNotice } from "./SiteOpeningNotice.js";

// The editor's window while another site opens (#1745): File › Open pressed again does nothing,
// and this says why, once a file has been chosen and a second has passed.

const noop = () => undefined;

const registry = createCommandRegistry();
registry.register({ id: COMMAND_IDS.newSite, label: "New Site…", menu: "file", run: noop });
registry.register({ id: COMMAND_IDS.openSite, label: "Open Site…", menu: "file", run: noop });

const meta = {
  title: "Start/SiteOpeningNotice",
  component: SiteOpeningNotice,
  // The whole window, as the app shows it.
  tags: ["full-window"],
  parameters: { layout: "fullscreen" },
  args: { className: "fixed top-14 left-1/2 -translate-x-1/2" },
  // The wait it shows mustn't outlast the story.
  beforeEach: () => endSiteOpening,
} satisfies Meta<typeof SiteOpeningNotice>;
export default meta;
type Story = StoryObj<typeof meta>;

/** In the editor, over the page, after File › Open: a site is opening. */
export const InTheEditor: Story = {
  render: (args) => (
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <div style={{ height: "100vh" }} className="flex flex-col bg-background text-foreground">
          <TitleBar siteName="Rosa's Bakery" />
          <div className="m-6 flex-1 rounded-md border border-border bg-panel" />
        </div>
        <SiteOpeningNotice {...args} />
      </TooltipProvider>
    </CommandRegistryProvider>
  ),
  play: async ({ canvasElement }) => {
    // A site that's opening, the person's file already chosen.
    void openSiteWith(() => new Promise(() => undefined), noop);
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    for (let tries = 0; tries < 50; tries++) {
      if (canvasElement.ownerDocument.querySelector('[role="status"] svg') !== null) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("The notice never showed");
  },
};
