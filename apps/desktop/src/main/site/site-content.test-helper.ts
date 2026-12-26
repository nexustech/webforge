import { DEFAULT_THEME } from "@webforge/model";
import { testHash } from "@webforge/model/testing";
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

/** `content` with one image in Media, "menu", whose file is `fileName`. */
export const withPicture = (content: SiteContent, fileName: string): SiteContent => ({
  ...content,
  media: [{ id: "menu", name: "menu", fileName, mimeType: "image/png", hash: testHash(), alt: "" }],
});
