import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import type { PublishDestination } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { publishFailure } from "./publish-flow.js";
import {
  sayCancelled,
  sayFailedPartWay,
  sayFailedUnsure,
  saySettled,
  type ToSay,
} from "./publish-notices.js";

// What a publish says once it's over, where no dialog shows it (#3144, #3177, #3178).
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
function failPartWay(reason: "network" | "rules-refused" | "rules-unfinished" | "too-large"): void {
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

/** Stopped as it wrote the host's .htaccess, which may be part-written (#3249). */
export const RulesUnfinished: Story = noticeStory(() => {
  failPartWay("rules-unfinished");
}, /ask your host to restore/);

/** A list on the host that can't be read: nothing was sent, and it stays until it's closed (#3249). */
export const ListUnreadable: Story = noticeStory(() => {
  const why = publishFailure({ status: "failed", reason: "list-unreadable" }, testSite());
  toast.error(why, UNTIL_CLOSED);
}, /nothing was sent/);

/** A file on the host far too large to read, met once files had been sent (#2949). */
export const TooLarge: Story = noticeStory(() => {
  failPartWay("too-large");
}, /far too large/);

/** The connection dropped once Netlify had all of it, so it may be live (#3178). */
export const LostTouch: Story = noticeStory(() => {
  sayFailedUnsure(NETLIFY, "network");
}, /lost touch with Netlify/);

/** Netlify still hadn't finished when the app stopped waiting. */
export const NetlifySlow: Story = noticeStory(() => {
  sayFailedUnsure(NETLIFY, "timeout");
}, /taking a long time/);

/** What became of a publish sent on 2 January, as the site is opened again. */
function found(of: Pick<ToSay, "outcome" | "republished" | "earlier">): void {
  const destination = of.outcome === "cut-off" ? HOST : NETLIFY;
  saySettled({ ...of, destination, sentAt: "2027-01-02T10:04:00.000Z" }, "en-GB");
}

/** It went live with nobody there to hear (#3178). */
export const WentLive: Story = noticeStory(() => {
  found({ outcome: "live" });
}, /went live with what you sent/);

/** It went live, and the website was then published from elsewhere. */
export const WentLiveReplaced: Story = noticeStory(() => {
  found({ outcome: "replaced" });
}, /published again since/);

/** Netlify stopped it. */
export const NeverWentLive: Story = noticeStory(() => {
  found({ outcome: "not-live" });
}, /didn't go live/);

/** A publish to a web host cut off as the app closed (#3233). */
export const CutOff: Story = noticeStory(() => {
  found({ outcome: "cut-off", earlier: true });
}, /a mix of old and new/);

/** A saved version's republish cut off so: the longest of them. */
export const RepublishCutOff: Story = noticeStory(() => {
  found({ outcome: "cut-off", republished: true });
}, /a mix of two versions/);
