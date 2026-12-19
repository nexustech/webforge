import { join } from "node:path";
import { expect } from "@playwright/test";
import { readTemplates } from "@webforge/templates/node";
import { CHECK_TEMPLATES } from "../exported-site.js";
import { type FixtureSite, siteDir } from "./site.js";

/** Every template, exported as a site made from it starts (3.10), one folder each by its id. */
export const TEMPLATES_SITE: FixtureSite = {
  title: "export every template, as a site made from it starts (3.10)",
  dir: siteDir("templates"),
  ...(CHECK_TEMPLATES ? {} : { skip: "Nothing the templates are made from has changed" }),
  // Each template's photos are encoded in each size and format: up to a minute apiece on a loaded
  // CI runner.
  timeoutMs: readTemplates().length * 60_000,
  async build() {
    // Loaded only when the build runs, as `exportThroughPipeline` is (sites/site.ts).
    const { exportTemplate } = await import("../template-export.js");
    for (const folder of readTemplates()) {
      const pages = await exportTemplate(folder, join(TEMPLATES_SITE.dir, folder.template.id));
      expect(pages, folder.template.id).toContain("index.html");
    }
  },
};
