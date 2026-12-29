import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { readTemplates } from "@webforge/templates/node";
import { CHECK_TEMPLATES } from "../exported-site.js";
import { exportTemplateThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** Every template, exported as a site made from it starts (3.10), one folder each by its id. */
export const TEMPLATES_SITE: FixtureSite = {
  title: "export every template, as a site made from it starts (3.10)",
  dir: siteDir("templates"),
  async build(dir) {
    test.skip(!CHECK_TEMPLATES, "Nothing the templates are made from has changed");
    const folders = readTemplates();
    // Each template's photos are encoded in each size and format: up to a minute apiece on a loaded
    // CI runner.
    test.setTimeout(Math.max(1, folders.length) * 60_000);
    for (const folder of folders) {
      const pages = await exportTemplateThroughPipeline(folder, join(dir, folder.template.id));
      expect(pages, folder.template.id).toContain("index.html");
    }
  },
};
