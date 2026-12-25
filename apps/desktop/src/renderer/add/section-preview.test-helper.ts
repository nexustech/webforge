import type { ImageMeta, MediaId, NodeDoc, SharedSectionId, SiteDoc } from "@webforge/model";
import { EDITOR_RENDER_CONTEXT, siteLibrary } from "@webforge/site-components";
import { vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { createSectionPreviews } from "./section-preview.js";

export const HOURS = "shared-hours" as SharedSectionId;
export const { theme } = starterSite();
/** The section "Opening hours" stores: the same object until it is edited, as in the document. */
const HOURS_SECTION: NodeDoc = {
  type: "Section",
  props: { id: "s", content: [{ type: "Heading", props: { id: "t", text: "Opening hours" } }] },
};

export function setUp(status: "compiled" | "failed" = "compiled") {
  const compileCss = vi.fn(async () =>
    status === "compiled"
      ? {
          status,
          css: '@font-face {\n  font-family: "Inter";\n  src: url("webforge-font:inter-latin-400-normal.woff2");\n}\n.wf-hero{color:red}',
          bodyClass: "flex min-h-screen flex-col bg-base-100 font-sans text-base-content",
        }
      : { status, retry: false },
  );
  const previews = createSectionPreviews({
    library: () => siteLibrary,
    theme: () => theme,
    sharedSection: (id) => (id === HOURS ? HOURS_SECTION : undefined),
    sharedContext: () => EDITOR_RENDER_CONTEXT,
    compileCss,
  });
  return { previews, compileCss };
}

/** The hash of {@link shopPhoto}, which its address has. */
export const SHOP_HASH = "a".repeat(64);
const SHOP = "shop" as MediaId;
/** Media holding one picture, `shop`, with `alt` as its alt text. */
export function shopPhoto(alt = "Our shop front"): SiteDoc["media"] {
  const shop: ImageMeta = {
    id: SHOP,
    hash: SHOP_HASH,
    name: "shop-front",
    fileName: "Shop front.jpg",
    kind: "image",
    mimeType: "image/jpeg",
    width: 1600,
    height: 1000,
    alt,
  };
  return { [SHOP]: shop };
}
