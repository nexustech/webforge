import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createStore } from "zustand/vanilla";
import type { ComponentQuestion } from "../editor/code-trust.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { KeepCodeDialog } from "./KeepCodeDialog.js";

function Asking({ name }: { readonly name: string }) {
  const [state] = useState(() =>
    createStore<{ readonly question: ComponentQuestion }>(() => ({
      question: { name, answer: () => undefined },
    })),
  );
  return <KeepCodeDialog state={state} />;
}

const meta = {
  title: "Dialogs/Keep the Code",
  component: Asking,
  tags: ["short-window"],
} satisfies Meta<typeof Asking>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Asked from the Edit panel, for one that came with the site (#2165). */
export const Asked: Story = { args: { name: "Price card" } };

/** Under the longest name one can have. */
export const LongName: Story = { args: { name: LONGEST_COMPONENT_NAME } };
