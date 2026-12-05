import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { CloudUploadIcon, DownloadIcon, EyeIcon, FolderOpenIcon, Undo2Icon } from "lucide-react";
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
      <Button unavailable tooltip={NOTHING_CHANGED}>
        Primary
      </Button>
      <Button variant="secondary" unavailable tooltip={NOTHING_CHANGED}>
        Secondary
      </Button>
      <Button variant="outline" unavailable tooltip={NOTHING_CHANGED}>
        Outline
      </Button>
      <Button variant="ghost" unavailable tooltip={NOTHING_CHANGED}>
        Ghost
      </Button>
      <Button variant="destructive" unavailable tooltip={NOTHING_CHANGED}>
        Delete
      </Button>
    </div>
  ),
};

/** Every variant disabled: muted text, and a muted fill where the variant has one (#1010). */
export const Disabled: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled>Primary</Button>
        <Button variant="secondary" disabled>
          Secondary
        </Button>
        <Button variant="outline" disabled>
          Outline
        </Button>
        <Button variant="ghost" disabled>
          Ghost
        </Button>
        <Button variant="destructive" disabled>
          Delete
        </Button>
        <Button variant="link" disabled>
          Link
        </Button>
      </div>
      <div className="flex items-center gap-1 bg-titlebar p-1">
        <Button variant="ghost" disabled>
          <EyeIcon className="text-info" />
          Preview
        </Button>
        <Button size="icon" variant="ghost" aria-label="Undo" disabled>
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
        <EyeIcon className="text-info" />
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
