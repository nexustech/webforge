import type { Meta, StoryObj } from "@storybook/react-vite";
import { QUIET_ACTION_TOAST, Toaster, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import { starterSite } from "../../shared/starter-site.js";
import { namedNotDrawn } from "../editor/image-file-name.js";
import { createPreferencesStore } from "../shell/preferences-store.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { exportFailure, progressText } from "./export-command.js";

// What an export and a publish say of the site's own components (C5, #2163), and what the window
// says of a failure nothing else shows (#3138). What a cancel says is in
// ../publish/PublishNotices.stories.tsx.
const meta = {
  title: "Shell/Build notices",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An export under way, as its hidden view draws the items made for the site. */
export const DrawingItems: Story = noticeStory(() => {
  toast.loading(t("export.working"), {
    description: progressText({ stage: "components", done: 2, total: 12 }),
    action: { label: t("export.cancel"), onClick: () => undefined },
    className: QUIET_ACTION_TOAST,
    duration: Number.POSITIVE_INFINITY,
  });
}, "Drawing items made for your site (3 of 12)");

const undrawn = { status: "failed", reason: "not-drawn" } as const;

/** An export stopped for one that couldn't be drawn, under the longest name it can have. */
export const ExportNotDrawn: Story = noticeStory(() => {
  toast.error(
    exportFailure({ ...undrawn, item: LONGEST_COMPONENT_NAME, page: "About us" }, starterSite()),
    { duration: Number.POSITIVE_INFINITY },
  );
}, /on the page “About us” just now/);

/** A publish with everything sent, which can still be cancelled (#3144). */
export const PublishFinishing: Story = noticeStory(() => {
  toast.loading(t("publish.run.working"), {
    description: t("publish.progress.finishing"),
    action: { label: t("publish.run.cancel"), onClick: () => undefined },
    className: QUIET_ACTION_TOAST,
    duration: Number.POSITIVE_INFINITY,
  });
}, "Waiting for Netlify to finish");

/** A new Netlify site that may be there after all, said once Publish has closed (#3138). */
export const NetlifySiteUnsure: Story = noticeStory(() => {
  toast.error(t("publish.netlify.createTimedOut"), {
    action: { label: t("publish.netlify.openPublish"), onClick: () => undefined },
    duration: Number.POSITIVE_INFINITY,
  });
}, /may have made the site already/);

/** A publish stopped for one in the Header. */
export const PublishNotDrawn: Story = noticeStory(() => {
  toast.error(
    t("publish.failed.not-drawn", namedNotDrawn({ item: "Opening hours", place: "header" })),
    { duration: Number.POSITIVE_INFINITY },
  );
}, /in the Header just now/);

/** Publish clicked while the last one is still ending (#3138). */
export const PublishBusy: Story = noticeStory(() => {
  toast(t("publish.run.busy"));
}, /hasn't finished yet/);

/** Something clicked that failed, with no message of its own (#3138). */
export const ActionFailed: Story = noticeStory(() => {
  toast.error(t("action.failed"));
}, /didn't work/);

/** A change to the app's settings that couldn't be saved (#3138): there until it's closed. */
export const SettingsNotSaved: Story = noticeStory(() => {
  createPreferencesStore(
    { preferences: DEFAULT_PREFERENCES },
    { preferences: () => Promise.reject(new Error("The disk is full")) },
  ).change({ theme: "dark" });
}, /couldn't save your last change/);

/** What they told Start a Site about their business couldn't be read (#3138), as the site opens. */
export const BusinessUnread: Story = noticeStory(() => {
  toast.error(t("assistant.business.readFailed"), UNTIL_CLOSED);
}, /told .* about your business/);
