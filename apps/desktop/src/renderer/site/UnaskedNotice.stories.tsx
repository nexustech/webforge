import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster, toast, whenOffToasts } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { useEffect } from "react";
import { screen } from "storybook/test";
import { announceSkipped } from "../editor/ask-first.js";
import { installUndoToasts } from "../editor/undo-toasts.js";
import { askFirstForTest, sessionWith, siteWideForTest } from "../testing/fixtures.js";
import { pagesPanelDepsForTest } from "../testing/site-fixtures.js";
import { pagesPanelActions } from "./register-site-panel.js";

/**
 * Deletes a page the menu links to with *Ask before changes…* off (#2543), wired as the window
 * wires it: no question, and the notice says what changed, with Undo. It stays for the screenshot.
 */
function DeletedUnasked() {
  useEffect(() => {
    const session = sessionWith();
    const siteWide = siteWideForTest({ askFirst: false });
    const stopAnnouncing = announceSkipped(siteWide, askFirstForTest({ session }));
    const stopToasts = installUndoToasts(session, {
      show: (message, options) =>
        toast(message, { ...options, duration: Number.POSITIVE_INFINITY }),
      dismiss: (id) => toast.dismiss(id),
      whenOff: whenOffToasts,
    });
    const actions = pagesPanelActions(session, pagesPanelDepsForTest({ siteWide }));
    actions.add("About");
    actions.remove(session.ui.getState().pageId);
    return () => {
      stopAnnouncing();
      stopToasts();
      toast.dismiss();
    };
  }, []);
  return null;
}

/** What a notice's Undo says once its time is over and other changes have been made (#2873). */
function UndidNothing() {
  useEffect(() => {
    toast(t("editor.undo.notNewest"), { duration: Number.POSITIVE_INFINITY });
    return () => void toast.dismiss();
  }, []);
  return null;
}

const meta = {
  title: "Shell/Unasked notice",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A page deleted without its question: what changed, how far it reached, and Undo. */
export const DeletedPage: Story = {
  render: (_args, { globals }) => (
    <div className="h-40">
      <StoryToaster globals={globals} />
      <DeletedUnasked />
    </div>
  ),
  play: async () => {
    await screen.findByText("Deleted page “About” · 3 pages of your site changed");
  },
};

/** An Undo clicked too late to take back its step alone: why nothing was undone, and where to go. */
export const TooLateToUndo: Story = {
  render: (_args, { globals }) => (
    <div className="h-40">
      <StoryToaster globals={globals} />
      <UndidNothing />
    </div>
  ),
  play: async () => {
    await screen.findByText(t("editor.undo.notNewest"));
  },
};
