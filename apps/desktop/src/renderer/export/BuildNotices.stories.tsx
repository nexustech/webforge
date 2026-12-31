import type { Meta, StoryObj } from "@storybook/react-vite";
import { QUIET_ACTION_TOAST, Toaster, toast } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { useEffect } from "react";
import { screen } from "storybook/test";
import { starterSite } from "../../shared/starter-site.js";
import { namedNotDrawn } from "../editor/image-file-name.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { exportFailure, progressText } from "./export-command.js";

/** One notice, put up as an export or a publish does, which stays for the screenshot. */
function Showing({ show }: { readonly show: () => void }) {
  useEffect(() => {
    show();
    return () => {
      toast.dismiss();
    };
  }, [show]);
  return null;
}

// What an export and a publish say of the site's own components (C5, #2163), and of a cancel
// (#3144).
const meta = {
  title: "Shell/Build notices",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

const story = (show: () => void, words: string | RegExp): Story => ({
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Showing show={show} />
    </div>
  ),
  play: async () => {
    await screen.findByText(words);
  },
});

/** An export under way, as its hidden view draws the items made for the site. */
export const DrawingItems: Story = story(() => {
  toast.loading(t("export.working"), {
    description: progressText({ stage: "components", done: 2, total: 12 }),
    action: { label: t("export.cancel"), onClick: () => undefined },
    className: QUIET_ACTION_TOAST,
    duration: Number.POSITIVE_INFINITY,
  });
}, "Drawing items made for your site (3 of 12)");

const undrawn = { status: "failed", reason: "not-drawn" } as const;

/** An export stopped for one that couldn't be drawn, under the longest name it can have. */
export const ExportNotDrawn: Story = story(() => {
  toast.error(
    exportFailure({ ...undrawn, item: LONGEST_COMPONENT_NAME, page: "About us" }, starterSite()),
    { duration: Number.POSITIVE_INFINITY },
  );
}, /on the page “About us” just now/);

/** A publish with everything sent, which can still be cancelled (#3144). */
export const PublishFinishing: Story = story(() => {
  toast.loading(t("publish.run.working"), {
    description: t("publish.progress.finishing"),
    action: { label: t("publish.run.cancel"), onClick: () => undefined },
    className: QUIET_ACTION_TOAST,
    duration: Number.POSITIVE_INFINITY,
  });
}, "Waiting for Netlify to finish");

/** A publish cancelled then, and Netlify couldn't be asked whether that was in time (#3144). */
export const PublishCancelUnsure: Story = story(() => {
  toast.error(t("publish.run.cancelUnsure"), { duration: Number.POSITIVE_INFINITY });
}, /cancelled in time/);

/** A new Netlify site that may be there after all, said once Publish has closed (#3138). */
export const NetlifySiteUnsure: Story = story(() => {
  toast.error(t("publish.netlify.createTimedOut"), {
    action: { label: t("publish.netlify.openPublish"), onClick: () => undefined },
    duration: Number.POSITIVE_INFINITY,
  });
}, /may have made the site already/);

/** A publish stopped for one in the Header. */
export const PublishNotDrawn: Story = story(() => {
  toast.error(
    t("publish.failed.not-drawn", namedNotDrawn({ item: "Opening hours", place: "header" })),
    { duration: Number.POSITIVE_INFINITY },
  );
}, /in the Header just now/);
