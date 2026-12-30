import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentId } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { createStore } from "zustand/vanilla";
import { KeepCodeNotice } from "./KeepCodeNotice.js";

const { id } = testComponent("card000000000000", { label: "Price card", place: "section" });

const meta = {
  title: "Edit/Keep the Code notice",
  component: KeepCodeNotice,
  args: {
    id,
    trust: {
      untrustedComponents: createStore<ReadonlySet<ComponentId>>(() => new Set([id])),
      confirmComponent: async () => false,
    },
  },
  // As wide as the Edit panel.
  decorators: [
    (Story) => (
      <div className="w-72 bg-panel pb-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof KeepCodeNotice>;

export default meta;

/** Under the Edit panel's heading, for one whose code isn't trusted on this computer (#2165). */
export const NotKept: StoryObj<typeof meta> = {};
