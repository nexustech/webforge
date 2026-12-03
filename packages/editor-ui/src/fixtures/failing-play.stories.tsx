import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

// Stories whose plays fail on purpose, for e2e/visual/stories.spec.ts's self-test (#1835): it
// checks that the suite fails each with its message, as it must any story whose play fails, and
// one that turns throwing off by that setting (#1858).
// `fails-on-purpose` keeps them out of the suite's other checks, and `!dev` out of the sidebar.
// Each message starts with FAILS_ON_PURPOSE, which the self-test looks for.

/** What each of these plays' messages starts with. Keep in step with stories.spec.ts. */
const FAILS_ON_PURPOSE = "Fails on purpose (#1835)";

const meta = {
  title: "Tests/Failing play",
  tags: ["fails-on-purpose", "!dev"],
  render: () => <p>This story's play fails on purpose.</p>,
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** A play that throws. */
export const Throws: Story = {
  play: () => {
    throw new Error(`${FAILS_ON_PURPOSE}: a play that throws`);
  },
};

/**
 * A play that throws, in a story that turns throwing off (#1858): Storybook shows nothing, so the
 * suite fails the setting itself, on every story.
 */
export const ThrowingOff: Story = {
  parameters: { throwPlayFunctionExceptions: false },
  play: () => {
    throw new Error(`${FAILS_ON_PURPOSE}: a play that throws, with throwing turned off`);
  },
};

/** A play whose check fails. */
export const FailedCheck: Story = {
  play: async () => {
    await expect(1, `${FAILS_ON_PURPOSE}: a failing expect`).toBe(2);
  },
};
