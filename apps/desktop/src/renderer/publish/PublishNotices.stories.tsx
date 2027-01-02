import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import type { PublishDestination } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { publishFailure, sayCancelled, sayFailedPartWay } from "./publish-flow.js";

// What a publish says once it's over, where no dialog shows it (#3144, #3177).
const meta = {
  title: "Shell/Publish notices",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

const NETLIFY: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Rosa's Bakery",
  kind: "netlify",
};

const HOST: PublishDestination = {
  id: "7a2d2c7f-9b4f-4d2f-8e66-3a6d2f1b8c21",
  name: "My Host",
  kind: "file-transfer",
  settings: {
    protocol: "sftp",
    host: "sftp.example.com",
    user: "rosa",
    folder: "/",
    signIn: "password",
  },
};

/** Says that a publish to a web host failed for `reason`, with files sent already. */
function failPartWay(reason: "network" | "rules-refused" | "too-large"): void {
  const failed = { status: "failed", reason, partWay: true } as const;
  sayFailedPartWay(HOST, reason, publishFailure(failed, testSite(), { reached: "uploading" }));
}

/** A publish cancelled then, and Netlify couldn't be asked whether that was in time (#3144). */
export const CancelUnsure: Story = noticeStory(() => {
  sayCancelled(NETLIFY, { unsure: true });
}, /cancelled in time/);

/** A publish to a web host cancelled with files sent already, and a version to go back to (#3177). */
export const CancelPartWay: Story = noticeStory(() => {
  sayCancelled(HOST, { partWay: true, canGoBack: true });
}, /open Version History/);

/** The first publish cancelled so: no earlier version to go back to. */
export const FirstCancelPartWay: Story = noticeStory(() => {
  sayCancelled(HOST, { partWay: true });
}, /Publish again to finish\./);

/** A saved version's republish cancelled so. */
export const RepublishPartWay: Story = noticeStory(() => {
  sayCancelled(HOST, { partWay: true, canGoBack: true }, { version: true });
}, /mix of two versions/);

/** A publish whose connection dropped with files sent already. */
export const FailedPartWay: Story = noticeStory(() => {
  failPartWay("network");
}, /may already have some/);

/** A host that won't let its .htaccess be changed: what the website has by then, and the way out (#3197). */
export const RulesRefused: Story = noticeStory(() => {
  failPartWay("rules-refused");
}, /turn off “Redirect old addresses/);

/** A file on the host far too large to read, met once files had been sent (#2949). */
export const TooLarge: Story = noticeStory(() => {
  failPartWay("too-large");
}, /far too large/);
