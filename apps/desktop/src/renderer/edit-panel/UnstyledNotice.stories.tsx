import type { Meta, StoryObj } from "@storybook/react-vite";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { createStore } from "zustand/vanilla";
import { LONGEST_COMPONENT_NAME, sessionWith } from "../testing/fixtures.js";
import { UnstyledNotice } from "./UnstyledNotice.js";

const card = testComponent("card000000000000", { label: LONGEST_COMPONENT_NAME });
const session = sessionWith(
  testSite([testNode(card.type, "card")], { components: { [card.id]: card } }),
);
session.select("card");

const meta = {
  title: "Edit/Too many styles notice",
  component: UnstyledNotice,
  args: {
    id: card.id,
    session,
    unstyled: createStore<ReadonlySet<string>>(() => new Set(["card"])),
  },
  // As wide as the Edit panel.
  decorators: [
    (Story) => (
      <div className="w-72 bg-panel pb-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UnstyledNotice>;

export default meta;

/** Under the Edit panel's heading, on a page with more styles than it can show, by the longest name. */
export const TooMany: StoryObj<typeof meta> = {};
