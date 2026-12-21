import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { within } from "storybook/test";
import { pressKeepsSizes } from "../../stories.js";
import { CopyButton } from "./copy-button.js";

const meta = {
  title: "Base/CopyButton",
  component: CopyButton,
  parameters: { layout: "centered" },
  args: { copied: false, label: "Copy this address", copiedLabel: "Copied" },
} satisfies Meta<typeof CopyButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A Copy button that says Copied once pressed, beside what it copies, as AI Apps has it. */
function Row({ icon }: { readonly icon?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div data-testid="row" className="flex w-64 items-center gap-2 text-sm">
      <code className="min-w-0 flex-1 break-all font-mono">http://127.0.0.1:47321/mcp</code>
      <CopyButton
        variant="outline"
        size="sm"
        icon={icon === true}
        copied={copied}
        label={icon ? "Copy" : "Copy this address"}
        copiedLabel="Copied"
        onClick={() => setCopied(true)}
      />
    </div>
  );
}

/** At rest: as wide as its longer label, whichever that is. */
export const AtRest: Story = {};

/** Once it has copied: Copied, in the same width. */
export const Copied: Story = { args: { copied: true } };

/**
 * Pressed beside what it copies (#2692): Copied, shorter than its label, leaves the button and its
 * row the size they were, so nothing moves under the pointer.
 */
export const PressedInARow: Story = {
  render: () => <Row />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await pressKeepsSizes(
      canvas.getByRole("button", { name: "Copy this address" }),
      () => canvas.findByRole("button", { name: "Copied" }),
      canvas.getByTestId("row"),
    );
  },
};

/** With its icon, a tick once copied, and Copied longer than its label: still one width. */
export const PressedWithIcon: Story = {
  render: () => <Row icon />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await pressKeepsSizes(
      canvas.getByRole("button", { name: "Copy" }),
      () => canvas.findByRole("button", { name: "Copied" }),
      canvas.getByTestId("row"),
    );
  },
};
