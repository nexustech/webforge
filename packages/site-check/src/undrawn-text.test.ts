import type { MediaId, SiteDoc } from "@webforge/model";
import { testComponent, testFile, testNode, testSite } from "@webforge/model/testing";
import { catalogueWith, drawnForBuild } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import {
  brokenLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  unpublishedLinksRule,
} from "./rules/content.js";
import { underlinedTextRule } from "./rules/look.js";
import { largeFilesRule } from "./rules/media.js";
import { DRAFT, findIn, withDraft } from "./test-site.test-helper.js";
import type { CheckRule } from "./types.js";

// A section's text whose switch is off (#1598) is on no page, so what its links and marks would do
// there is nothing to fix: the export leaves it out, and jumping to it would show nothing.

const own = testComponent("pricecard0000000");
// It draws nothing, so a build leaves it out (C5, #2163).
const catalogue = catalogueWith([own], drawnForBuild({}));

const linkTo = (href: string) => `<p>See <a href="webforge:${href}">this</a>.</p>`;

/** Stands for the home page's id in a link: each test's site has its own. */
const HOME = "home-page";

/** A site whose section of `type` has `text` under its title, its switch set to `showText`. */
function siteWith(type: string, text: string, showText: boolean): SiteDoc {
  const site = testSite(
    [
      testNode(type, "said", { title: "Kind words", showText, text, items: [] }),
      testNode("Section", "off", { hidden: true, advanced: { anchorId: "soups" }, content: [] }),
      testNode(own.type, "own", { advanced: { anchorId: "price" } }),
    ],
    { media: { ["brochure" as MediaId]: testFile("brochure", 20_000_000) } },
  );
  const said = site.pages[site.homePageId]?.doc.content[0];
  if (said !== undefined) said.props.text = text.replace(HOME, site.homePageId);
  return withDraft(site);
}

const CASES: readonly (readonly [string, CheckRule, string])[] = [
  ["a link to a page that's gone", brokenLinksRule, linkTo("page/gone")],
  ["a link to a draft page", draftLinksRule, linkTo(`page/${DRAFT}`)],
  ["a link to something a build leaves out", leftOutLinksRule, linkTo(`page/${HOME}#price`)],
  ["a link to a section not published", unpublishedLinksRule, linkTo(`page/${HOME}#soups`)],
  ["a link to a large file", largeFilesRule, linkTo("file/brochure")],
  ["underlined text", underlinedTextRule, "<p><u>Open late</u></p>"],
];

describe.each(["Testimonials", "Faq"])("the text under the title of %s (#1598, #1608)", (type) => {
  it.each(CASES)("is checked for %s only while its switch is on", (_what, rule, text) => {
    const found = (showText: boolean) =>
      findIn(rule, siteWith(type, text, showText), { catalogue });
    expect(found(true)).toHaveLength(1);
    expect(found(false)).toEqual([]);
  });
});
