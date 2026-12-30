import { fileURLToPath } from "node:url";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";

// Site Check's rules and the export find a component by what its kind declares in the catalogue,
// never by its type name (#1995, anti-pattern 10). Here, as this package's tests run in Node and
// Site Check's don't: it reads both packages' files with `git grep`, importing neither.

/** The repository's root, which the guard searches from. */
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * What Site Check's rules and the export may still name, by the line it's on, each with why:
 * making a node of a kind, or a word that isn't a component's (#1995). Asking what a node is goes
 * by what its kind declares. Keyed on the line, not the file and the name, so a new use of an
 * allowed name (`node.type === "Heading"` in the thanks page) fails.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  // The blog's index page is made with a Latest posts section.
  'packages/pipeline/src/blog-pages.ts: type: "LatestPosts",': "makes the node",
  // The thanks page is made of a section with a heading, a line of text and a button.
  'packages/pipeline/src/thanks-page.ts: node(library, "Section", {': "makes the node",
  'packages/pipeline/src/thanks-page.ts: node(library, "Heading", {': "makes the node",
  'packages/pipeline/src/thanks-page.ts: node(library, "Text", {': "makes the node",
  'packages/pipeline/src/thanks-page.ts: node(library, "Button", {': "makes the node",
  // The page's shared regions, named in the HTML comments around them.
  'packages/pipeline/src/html.ts: function sharedRegion(name: "Header" | "Footer", html: string): string {':
    "the regions' names",
  'packages/pipeline/src/html.ts: ${sharedRegion("Header", page.header)}': "a region's name",
  'packages/pipeline/src/html.ts: ${sharedRegion("Footer", page.footer)}': "a region's name",
  // What a site's own component is written with, from `@webforge/component`, and the browser's Image.
  'packages/pipeline/src/component-findings.ts: "Carousel",': "a name of the module's",
  'packages/pipeline/src/component-findings.ts: "Tab",': "a name of the module's",
  'packages/pipeline/src/component-findings.ts: "Tabs",': "a name of the module's",
  'packages/pipeline/src/component-findings.ts: if (isGlobal(callee, "Image")) add("network", node, "new Image");':
    "the browser's own",
};

describe("Site Check's rules and the export", () => {
  // Where the guard looks: the rules, and the export, read the components as data (#1995). The
  // templates make sites from named components, as the export makes its pages, so they aren't here.
  // It runs with the pipeline's tests: `check:quick` picks it for a change to the pipeline or the
  // catalogue, not for one to Site Check's rules alone, which CI's full run covers.
  const PLACES = ["packages/site-check/src/rules", "packages/pipeline/src"];

  it("ask what a node is by what its kind declares, never its name (#1995)", () => {
    const names = `["'\`](${Object.keys(CATALOGUE).join("|")})["'\`]`;
    const sources = sourcesMatching(ROOT, names, PLACES).filter(
      (file) => !isTestOrStory(file.path) && !file.path.includes(".test-helper."),
    );
    // Each line that names one, once for each time it's there.
    const named = sources.flatMap((file) =>
      file.text
        .split("\n")
        .filter((line) => new RegExp(names).test(line))
        .map((line) => `${file.path}: ${line.trim()}`),
    );
    // Every allowed line is still there, which shows the search reads these files: a stale entry
    // goes, and one that names nothing would hide a search that finds nothing.
    expect(named.toSorted()).toEqual(Object.keys(ALLOWED).toSorted());
  });

  it("are where the guard looks", () => {
    // The search reads the rules' and the export's own files: each place has one it must find.
    const found = sourcesMatching(ROOT, "formsRule|privacyPageRule|withThanksPage", PLACES);
    const paths = found.map((file) => file.path);
    expect(paths).toContain("packages/site-check/src/rules/forms.ts");
    expect(paths).toContain("packages/site-check/src/rules/privacy.ts");
    expect(paths).toContain("packages/pipeline/src/thanks-page.ts");
  });
});
