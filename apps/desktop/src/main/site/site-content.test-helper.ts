import { DEFAULT_THEME } from "@webforge/model";
import type { SiteContent } from "../../shared/ipc/site.js";

/** A site as the renderer sends it, named `name`: one empty Home page, no Media. */
export const siteContent = (name: string): SiteContent => ({
  snapshot: {
    name,
    language: "en",
    theme: DEFAULT_THEME,
    layout: { header: [], footer: [] },
    pages: [
      { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
    ],
    media: [],
  },
  media: [],
  documents: [],
});
