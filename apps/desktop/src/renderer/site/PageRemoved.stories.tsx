import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { sessionWith } from "../testing/fixtures.js";
import { addPage, deletePage } from "./page-actions.js";
import { pageRemovedNotice } from "./page-removed-notice.js";

// What the person is told when a page goes while its Page Settings are open (#3126).
const meta = {
  title: "Shell/Page removed",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An About page gone as `how` says, and the notice that its Page Settings closed. */
function gone(how: "deleted" | "undone", changed: boolean) {
  const session = sessionWith();
  const id = addPage(session, "About");
  if (id === null) throw new Error("not added");
  if (how === "deleted") deletePage(session, id);
  else session.history.undo();
  pageRemovedNotice(session, Number.POSITIVE_INFINITY).tell({ id, title: "About" }, changed);
}

/** Nothing was changed in it: which step deleted the page, and its Undo. */
export const NothingChanged: Story = noticeStory(
  () => gone("deleted", false),
  t("pageSettings.closed"),
);

/** Something was: it says so, and stays until it's closed. */
export const SomethingChanged: Story = noticeStory(
  () => gone("deleted", true),
  t("pageSettings.closedNotSaved"),
);

/** The page went by an Undo of adding it: there's no step to undo. */
export const WentByUndo: Story = noticeStory(
  () => gone("undone", true),
  t("pageSettings.pageGone", { page: "About" }),
);
