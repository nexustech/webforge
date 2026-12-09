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
 * What Site Check's rules and the export may still name, each with why: making a node of a kind,
 * or a word that isn't a component's (#1995). Asking what a node is goes by what its kind declares.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  // The blog's index page is made with a Latest posts section.
  "packages/pipeline/src/blog-pages.ts LatestPosts": "makes the node",
  // The thanks page is made of a section with a heading, a line of text and a button.
  "packages/pipeline/src/thanks-page.ts Section": "makes the node",
  "packages/pipeline/src/thanks-page.ts Heading": "makes the node",
  "packages/pipeline/src/thanks-page.ts Text": "makes the node",
  "packages/pipeline/src/thanks-page.ts Button": "makes the node",
  // The page's shared regions, named in the HTML comments around them.
  "packages/pipeline/src/html.ts Header": "a region's name",
  "packages/pipeline/src/html.ts Footer": "a region's name",
};

describe("Site Check's rules and the export", () => {
  // Where the guard looks: the rules, and the export, read the components as data (#1995). The
  // templates make sites from named components, as the export makes its pages, so they aren't here.
  const PLACES = ["packages/site-check/src/rules", "packages/pipeline/src"];
  const quoted = (type: string) => new RegExp(`["'\`]${type}["'\`]`);

  it("ask what a node is by what its kind declares, never its name (#1995)", () => {
    const types = Object.keys(CATALOGUE);
    const sources = sourcesMatching(ROOT, `["'\`](${types.join("|")})["'\`]`, PLACES).filter(
      (file) => !isTestOrStory(file.path) && !file.path.includes(".test-helper."),
    );
    const named = sources.flatMap((file) =>
      types.filter((type) => quoted(type).test(file.text)).map((type) => `${file.path} ${type}`),
    );
    // Every allowed use is still there, which shows the search reads these files: a stale entry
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
