import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createStore } from "zustand/vanilla";
import type { CodeQuestion } from "../editor/code-trust.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { CodeTrustDialog } from "./CodeTrustDialog.js";

/** The question about `pieces`, as Preview, an export and a publish ask it. */
function Asking({ pieces }: { readonly pieces: NonNullable<CodeQuestion>["pieces"] }) {
  const [state] = useState(() =>
    createStore<{ readonly question: CodeQuestion }>(() => ({
      question: { pieces, answer: () => undefined },
    })),
  );
  return <CodeTrustDialog state={state} elementPlace={() => "Custom Code on “Home”"} />;
}

const meta = {
  title: "Dialogs/Code question",
  component: Asking,
} satisfies Meta<typeof Asking>;

export default meta;
type Story = StoryObj<typeof meta>;

const on = "header";
const place = "section";

/** Code of two items made for the site, one under the longest name it can have (C5, #2163). */
export const MadeForTheSite: Story = {
  // In the app's smallest window, 960 × 600.
  tags: ["short-window"],
  args: {
    pieces: [
      { kind: "code", part: "js", text: "count()" },
      {
        kind: "component",
        name: LONGEST_COMPONENT_NAME,
        place,
        on,
        nodeId: "hours",
        text: "hours()",
      },
      { kind: "component", name: "Price card", place, on, nodeId: "card", text: "card()" },
    ],
  },
};
