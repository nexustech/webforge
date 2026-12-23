import type { SiteSnapshot } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadNodeResources } from "../src/node-resources.js";
import type { PipelineResources } from "../src/resources.js";
import { buildSite } from "../src/site-build/run.js";
import type { BuiltSite } from "../src/site-build/types.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

let resources: PipelineResources;

beforeAll(async () => {
  resources = await loadNodeResources();
}, scaledTestTimeout(120_000));

const text = (site: BuiltSite, path: string) => new TextDecoder().decode(site.files.get(path));
const stylesheet = (site: BuiltSite) =>
  text(site, [...site.files.keys()].find((path) => path.startsWith("assets/css/site.")) ?? "");

/** The sample site with two Buttons on its home page, one with corners of its own. */
function withButtons(looks?: NonNullable<SiteSnapshot["theme"]["looks"]>): SiteSnapshot {
  const site = sampleSite();
  const [home, ...rest] = site.pages;
  if (home === undefined) throw new Error("The sample site has no pages");
  const buttons = [
    { type: "Button", props: { link: "about", id: "look", label: "Follows the look" } },
    { type: "Button", props: { link: "about", id: "own", label: "Its own", lookCorners: "none" } },
  ];
  return {
    ...site,
    ...(looks === undefined ? {} : { theme: { ...site.theme, looks } }),
    pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, ...buttons] } }, ...rest],
  };
}

/** A Button's opening tag, by its label. */
const buttonTag = (html: string, label: string) =>
  new RegExp(`<a [^>]*>(?:(?!</a>).)*${label}`, "s").exec(html)?.[0] ?? "";

describe("each kind's look in the export (3.12, CT-1)", () => {
  it(
    "draws every Button that doesn't set its corners in the theme's look for Buttons, styled",
    async () => {
      const built = await buildSite(
        withButtons({ Button: { lookCorners: "full" } }),
        siteLibrary,
        resources,
      );
      const index = text(built, "index.html");

      expect(buttonTag(index, "Follows the look")).toContain("rounded-full!");
      // A Button's own corners win over its kind's look.
      expect(buttonTag(index, "Its own")).toContain("rounded-none!");
      expect(buttonTag(index, "Its own")).not.toContain("rounded-full!");
      // The look's classes are compiled into the site's stylesheet with the page's own.
      expect(stylesheet(built)).toContain(String.raw`.rounded-full\!`);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "exports a site exactly as before when its theme has no looks",
    async () => {
      const without = await buildSite(withButtons(), siteLibrary, resources);
      const empty = await buildSite(withButtons({}), siteLibrary, resources);

      expect(text(empty, "index.html")).toBe(text(without, "index.html"));
      expect(stylesheet(empty)).toBe(stylesheet(without));
    },
    scaledTestTimeout(60_000),
  );
});
