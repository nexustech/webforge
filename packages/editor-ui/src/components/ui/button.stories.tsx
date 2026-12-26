import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { CloudUploadIcon, DownloadIcon, FolderOpenIcon, PlayIcon, Undo2Icon } from "lucide-react";
import { Button } from "./button.js";

const NOTHING_CHANGED = reason("editPanel.group.reset.nothing");

const meta = {
  title: "Base/Button",
  component: Button,
  args: { children: "Button" },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button>Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="destructive">Delete</Button>
      <Button variant="link">Link</Button>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Button size="sm">Small</Button>
      <Button>Default</Button>
      <Button size="icon" variant="ghost" aria-label="Undo">
        <Undo2Icon />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Undo">
        <Undo2Icon />
      </Button>
    </div>
  ),
};

/**
 * Every variant unavailable (#1517): it looks disabled but keeps the keyboard's focus, so its
 * tooltip, saying why, reaches the keyboard too.
 */
export const Unavailable: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button unavailable={NOTHING_CHANGED}>Primary</Button>
      <Button variant="secondary" unavailable={NOTHING_CHANGED}>
        Secondary
      </Button>
      <Button variant="outline" unavailable={NOTHING_CHANGED}>
        Outline
      </Button>
      <Button variant="ghost" unavailable={NOTHING_CHANGED}>
        Ghost
      </Button>
      <Button variant="destructive" unavailable={NOTHING_CHANGED}>
        Delete
      </Button>
    </div>
  ),
};

/**
 * Every variant unavailable: muted text, and a muted fill where the variant has one (#1010). Off
 * only with a reason (#2187), which its tooltip shows.
 */
export const Disabled: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button unavailable={NOTHING_CHANGED}>Primary</Button>
        <Button variant="secondary" unavailable={NOTHING_CHANGED}>
          Secondary
        </Button>
        <Button variant="outline" unavailable={NOTHING_CHANGED}>
          Outline
        </Button>
        <Button variant="ghost" unavailable={NOTHING_CHANGED}>
          Ghost
        </Button>
        <Button variant="destructive" unavailable={NOTHING_CHANGED}>
          Delete
        </Button>
        <Button variant="link" unavailable={NOTHING_CHANGED}>
          Link
        </Button>
      </div>
      <div className="flex items-center gap-1 bg-titlebar p-1">
        <Button variant="ghost" unavailable={NOTHING_CHANGED}>
          <PlayIcon className="text-info" />
          Preview
        </Button>
        <Button size="icon" variant="ghost" aria-label="Undo" unavailable={NOTHING_CHANGED}>
          <Undo2Icon />
        </Button>
      </div>
    </div>
  ),
};

/** The colour-coded title-bar actions (UI1): tinted icons, white labels. */
export const TitleBarActions: Story = {
  render: () => (
    <div className="flex items-center gap-1 bg-titlebar p-1">
      <Button variant="ghost">
        <FolderOpenIcon className="text-warning" />
        Open
      </Button>
      <Button variant="ghost">
        <PlayIcon className="text-info" />
        Preview
      </Button>
      <Button variant="ghost">
        <DownloadIcon className="text-success" />
        Export
      </Button>
      <Button variant="ghost">
        <CloudUploadIcon className="text-publish" />
        Publish
      </Button>
    </div>
  ),
};

/**
 * Buttons whose labels wrap (#2678), in a column too narrow for them: each grows from its size's
 * height, a long word with nowhere to break breaks anyway (`overflow-wrap`), and an icon keeps its
 * size beside the lines. Alignment and width are the caller's: these fill the column, their labels
 * to the left.
 */
export const Wrapping: Story = {
  render: () => (
    <ul className="m-0 flex w-56 list-none flex-col gap-1 p-0">
      <li>
        <Button wrap className="w-full justify-start text-left">
          Add a page about the opening hours of the shop
        </Button>
      </li>
      <li>
        <Button size="sm" variant="outline" wrap className="w-full justify-start text-left">
          Make the heading of the welcome section shorter and friendlier
        </Button>
      </li>
      <li>
        <Button size="sm" variant="outline" wrap className="w-full justify-start text-left">
          Remove “ClaudeCodeOnTheStudioLaptopInTheBackOffice”…
        </Button>
      </li>
      <li>
        <Button variant="outline" wrap className="w-full justify-start text-left">
          <FolderOpenIcon className="text-warning" />
          Open a site from another folder on this computer
        </Button>
      </li>
    </ul>
  ),
};
