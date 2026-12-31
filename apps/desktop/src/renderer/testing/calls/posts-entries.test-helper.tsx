import { t } from "@webforge/i18n";
import { sitePanelArea } from "../../site/area.js";
import { addBlog } from "../../site/blog-actions.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import { type CallEntry, menuItem, openMenu, twice } from "./call-judge.test-helper.js";

// Import Posts…' call (#3162): the system's file dialog, from a Blog's menu in Pages.

const draw: CallEntry["draw"] = (give) => {
  const api = fakePreloadApi({
    posts: {
      chooseFiles: async () => ({
        status: "chosen",
        files: [{ name: "bread.md", text: "# Fresh bread\n\nEvery day." }],
      }),
    },
  });
  give(api.posts);
  const session = sessionWith();
  addBlog(session);
  return drawArea({ area: sitePanelArea, api, session, panel: "site" });
};

export const postsEntries = {
  chooseFiles: [
    {
      name: "Import Posts…, in a Blog's menu",
      draw,
      before: () => openMenu(t("pages.actions", { name: t("blog.name") })),
      press: () => menuItem(t("blog.import")),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
