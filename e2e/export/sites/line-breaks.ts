import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** A title whose last line has one word unless its lines are evened out, and a paragraph likewise. */
export const TITLE = "Clear advice for growing businesses";
export const PARAGRAPH =
  "Prices that cover your costs, reward your time and still win the work you want";

const text = (id: string, className?: string): NodeDoc =>
  testNode("Text", id, {
    text: `<p>${PARAGRAPH}</p>`,
    ...(className === undefined ? {} : { advanced: { className } }),
  });

/** A page of titles, texts and buttons, for where their lines break (#1923). */
export const LINE_BREAKS_SITE: FixtureSite = {
  title: "export a page of titles and texts of several lines (#1923)",
  dir: siteDir("line-breaks"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const content = [
      testNode("Section", "plain", {
        content: [
          testNode("Heading", "title", { text: TITLE }),
          text("paragraph"),
          text("one-line", "text-nowrap"),
          testNode("Button", "button", {
            label: TITLE,
            link: { kind: "url", href: "https://example.com/" },
          }),
        ],
      }),
      testNode("Section", "kept", {
        advanced: { className: "whitespace-nowrap" },
        content: [testNode("Heading", "kept-title", { text: TITLE })],
      }),
    ];
    await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content } }],
      },
      dir,
    );
  },
};
