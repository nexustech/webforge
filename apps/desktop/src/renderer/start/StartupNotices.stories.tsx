import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster, toast } from "@webforge/editor-ui";
import { plural, t } from "@webforge/i18n";
import { useEffect } from "react";
import { type StartupNotice, showCrashNotice, showStartupNotice } from "./startup-notices.js";

// The notices that end four tasks by saying they worked and what to do next (#1740): a new site
// and a site opened from a ZIP, once the window has started over, a version saved, and posts
// imported. Each as the app shows it, at the bottom of the window. And the notice after a crash
// (#1733), which says what happened and where its report is, instead of a box to close.

const SITE = { name: "Rosa's Bakery", fileName: "Rosa's Bakery.wforge", folder: "Documents" };

/** Which notice the story shows. */
type Shown = StartupNotice | "versionSaved" | "postsImported" | "crashed";

/** Shows `shown`'s notice as the window does. */
function Notice({ shown }: { readonly shown: Shown }) {
  useEffect(() => {
    if (shown === "versionSaved") {
      toast.success(t("versionHistory.saved", { name: "Before the new menu" }), {
        description: t("versionHistory.savedNext"),
        action: { label: t("versionHistory.savedOpen"), onClick: () => undefined },
      });
    } else if (shown === "crashed") {
      showCrashNotice({
        openCrashReports: async () => null,
        markCrashNoticeSeen: async () => null,
      });
    } else if (shown === "postsImported") {
      toast.success(plural("blog.import.done", 12), {
        description: t("blog.import.doneNext", { blog: "News" }),
      });
    } else {
      showStartupNotice(shown, SITE);
    }
  }, [shown]);
  return null;
}

const meta = {
  title: "Shell/What to do next",
  component: Notice,
  parameters: { layout: "fullscreen" },
  args: { shown: "siteCreated" },
  render: (args, { globals }) => (
    <div className="h-48">
      {/* Each notice stays until the story is left, however late its screenshot (#2057): those
          that set no time of their own would close after Sonner's 4 s. */}
      <Toaster
        theme={globals.theme === "light" ? "light" : "dark"}
        duration={Number.POSITIVE_INFINITY}
      />
      <Notice {...args} />
    </div>
  ),
} satisfies Meta<typeof Notice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A new site, once the window has started over with it: where it's saved, then Publish. */
export const SiteCreated: Story = {};

/** A site opened from a ZIP: a site file of its own, apart from the ZIP. */
export const SiteOpenedFromZip: Story = { args: { shown: "siteOpenedFromZip" } };

/** A version saved: where to find it, with a button there. */
export const VersionSaved: Story = { args: { shown: "versionSaved" } };

/** Posts imported: where they are, by the blog's own name. */
export const PostsImported: Story = { args: { shown: "postsImported" } };

/**
 * After a crash, on the next start (#1733): it happened, the work was saved, and the report's
 * folder, until it's closed.
 */
export const Crashed: Story = { args: { shown: "crashed" } };
