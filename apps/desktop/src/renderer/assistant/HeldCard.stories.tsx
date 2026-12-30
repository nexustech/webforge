import type { Meta, StoryObj } from "@storybook/react-vite";
import { pressKeepsSizes } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { type ReactNode, useState } from "react";
import { expect, within } from "storybook/test";
import { HeldCard, type HeldOutcome, type HeldProblem } from "./HeldCard.js";

// The card for a reply's held changes (6.9e, AIA-5's Review before applying), at a side panel's
// width.
const meta = { title: "Assistant/Held changes" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const HELD = [
  { label: "AI (Assistant): Edited Hero title" },
  { label: "AI (Assistant): Added Text to Hero" },
  { label: "AI (Assistant): Changed Brand colour" },
];

/** The card's frame: a side panel's width and fill. */
function Frame({ children }: { readonly children: ReactNode }) {
  return <div className="w-80 rounded-md border border-border bg-panel p-3">{children}</div>;
}

/** The card waiting, applying, or after the changes went. */
const card = (options: {
  applying?: boolean;
  outcome?: HeldOutcome;
  problem?: HeldProblem;
}): Story => ({
  render: () => (
    <Frame>
      <HeldCard
        held={options.outcome === undefined ? HELD : []}
        links={[{ host: "business.example.com", href: "https://business.example.com/bakery" }]}
        outcome={options.outcome}
        problem={options.problem}
        applying={options.applying === true}
        onApply={() => undefined}
        onDiscard={() => undefined}
      />
    </Frame>
  ),
});

/** Right after the reply: nothing changed yet; Apply Changes, or Discard. */
export const Waiting: Story = card({});

/** Applying: the buttons wait. */
export const Applying: Story = card({ applying: true });

/** The card waiting, whose Apply Changes starts applying, as the panel's does. */
function Pressable() {
  const [applying, setApplying] = useState(false);
  return (
    <Frame>
      <HeldCard
        held={HELD}
        links={[]}
        applying={applying}
        onApply={() => setApplying(true)}
        onDiscard={() => undefined}
      />
    </Frame>
  );
}

/**
 * Apply Changes pressed (#2717): it says Applying… in the width it had, so it stays under the
 * pointer, and Discard beside it doesn't move.
 */
export const PressingApplyChanges: Story = {
  render: () => <Pressable />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const discard = canvas.getByRole("button", { name: t("assistant.held.discard") });
    const left = discard.getBoundingClientRect().left;
    await pressKeepsSizes(
      canvas.getByRole("button", { name: t("assistant.held.apply") }),
      t("assistant.held.applying"),
      "section",
    );
    expect(discard.getBoundingClientRect().left, "Discard's left edge after the press").toBe(left);
  },
};

/** Apply Changes didn't work (#3085): said above the buttons, which are there to press again. */
export const ApplyFailed: Story = card({ problem: "failed" });

/** The assistant is still at work on the site, so the changes can't be applied yet. */
export const ApplyBusy: Story = card({ problem: "busy" });

/** Discard didn't work: the changes still wait. */
export const DiscardFailed: Story = card({ problem: "not-discarded" });

/** Discarded by the person. */
export const Discarded: Story = card({ outcome: "discarded" });

/** Dropped when the person sent a new message. */
export const Replaced: Story = card({ outcome: "replaced" });
