import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { createSite } from "@webforge/model";
import { publishFailure, sayCancelled, sayFailedPartWay } from "./publish-flow.js";

const SITE = createSite({
  name: "Bakery",
  language: "en",
  homeTitle: "Home",
  notFoundTitle: "Not found",
});

// What a publish says once it's over, where no dialog shows it (#3144, #3177).
const meta = {
  title: "Shell/Publish notices",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A publish cancelled then, and Netlify couldn't be asked whether that was in time (#3144). */
export const CancelUnsure: Story = noticeStory(() => {
  sayCancelled("netlify", { unsure: true });
}, /cancelled in time/);

/** A publish to a web host cancelled with files sent already, and a version to go back to (#3177). */
export const CancelPartWay: Story = noticeStory(() => {
  sayCancelled("host", { partWay: true, canGoBack: true });
}, /open Version History/);

/** The first publish cancelled so: no earlier version to go back to. */
export const FirstCancelPartWay: Story = noticeStory(() => {
  sayCancelled("host", { partWay: true });
}, /Publish again to finish\./);

/** A saved version's republish cancelled so. */
export const RepublishPartWay: Story = noticeStory(() => {
  sayCancelled("host", { partWay: true, canGoBack: true }, { version: true });
}, /mix of two versions/);

/** A publish whose connection dropped with files sent already. */
export const FailedPartWay: Story = noticeStory(() => {
  const failed = { status: "failed", reason: "network", partWay: true } as const;
  sayFailedPartWay("host", publishFailure(failed, SITE, { reached: "uploading" }));
}, /may already have some/);
