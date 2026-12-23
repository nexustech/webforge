import type { NodeDoc, SharedSectionId } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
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
    compileCss,
  });
  return { previews, compileCss };
}
