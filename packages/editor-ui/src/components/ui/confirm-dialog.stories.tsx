import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConfirmDialog } from "./confirm-dialog.js";

const meta = {
  title: "Base/ConfirmDialog",
  component: ConfirmDialog,
  args: {
    open: true,
    title: "Delete Page “About”?",
    description: "Links to it will stop working. You can undo this with Undo.",
    confirm: "Delete Page",
    cancel: "Cancel",
    onConfirm: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A change past the page being edited that Undo brings back: the ordinary button (D7, #1445). */
export const Undoable: Story = {};

/** What Undo can't bring back: the button is red (T6, #1445). */
export const CantBeUndone: Story = {
  args: {
    title: "Delete “Before theme changes”?",
    description: "This can't be undone. Your site itself doesn't change.",
    confirm: "Delete Version",
    destructive: true,
  },
};

/** Two paragraphs, and a long web address that wraps anywhere (S18). */
export const Paragraphs: Story = {
  args: {
    title: "Download the checker?",
    description: (
      <>
        <p>
          Site Check downloads its accessibility checker once, from
          https://registry.example.com/packages/accessibility-checker/releases/latest/checker.js.
        </p>
        <p>It's open source, under the MPL-2.0 licence.</p>
      </>
    ),
    confirm: "Download",
  },
};

/**
 * An AI app's plan: long, so it scrolls with the buttons kept (S30); a picture of what it would
 * change under it; and a second answer before Cancel (5.35).
 */
export const AppsPlan: Story = {
  args: {
    title: "Let “Helper” change your site?",
    description: `${"It will update the header on every page, change the theme's colours and add a new logo.\n\n".repeat(12)}6 pages of your site will change.`,
    confirm: "Allow",
    long: true,
    alternative: { label: "Always allow", onSelect: () => undefined },
    children: (
      <figure className="m-0 flex flex-col items-center gap-1">
        <div className="size-16 rounded-md border border-border bg-input" />
        <figcaption className="text-muted-foreground text-xs">New logo</figcaption>
      </figure>
    ),
  },
};
