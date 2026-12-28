import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { Undo2Icon } from "lucide-react";
import { Button } from "./button.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.js";

const meta = {
  title: "Base/Tooltip",
  component: Tooltip,
  parameters: { layout: "centered" },
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
  render: () => (
    <Tooltip open>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Undo">
          <Undo2Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
    </Tooltip>
  ),
};

/** The longest words a control shows, a failed save's: wrapped at the largest width (#2836). */
export const Long: Story = {
  render: () => (
    <Tooltip open>
      <TooltipTrigger asChild>
        <Button variant="ghost">Not saved</Button>
      </TooltipTrigger>
      <TooltipContent>{t("storage.saveFailed.noCopy")}</TooltipContent>
    </Tooltip>
  ),
};

/** A file's path has no spaces to wrap at. */
export const LongPath: Story = {
  render: () => (
    <Tooltip open>
      <TooltipTrigger asChild>
        <Button variant="ghost">Bakery</Button>
      </TooltipTrigger>
      <TooltipContent>
        {String.raw`C:\Users\sample\Documents\Webforge\Bakery-on-the-corner-spring-and-summer-menu-2026.webforge`}
      </TooltipContent>
    </Tooltip>
  ),
};
