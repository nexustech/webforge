import { type NodeDoc, ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** A post's text with a quotation (#3143), as an import stores one. */
const POST_TEXT = "<p>Before</p><blockquote><p>In a text</p></blockquote><p>After</p>";
/** Quotations a person wrote themself, one in the class a Webforge text has. */
const THEIRS =
  '<blockquote>Theirs</blockquote><div class="text-body"><blockquote>Theirs inside</blockquote></div>';

const CARD = testComponent("quotecard0000000", {
  label: "Quote card",
  place: "element",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "" },
});
const card = testNode(CARD.type, "own", { title: "Ours" });

const quote = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc =>
  testNode("Quote", id, {
    quote: "<p>Best bread in town.</p>",
    name: "Sam",
    source: "The Leeds Post",
    ...props,
  });

/** A page of Quotes (#1533) and of quotations in a text, Custom Code and a site's own component (#3143). */
export const QUOTE_SITE: FixtureSite = {
  title: "export a page of quotes and quotations (#1533, #3143)",
  dir: siteDir("quote"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const content = [
      testNode("Section", "plain", {
        content: [
          quote("line"),
          quote("mark", { style: "mark" }),
          quote("centre", { lookAlign: "centre" }),
          quote("long-word", { quote: `<p>${"Donaudampfschifffahrt".repeat(6)}</p>` }),
          testNode("Text", "text", { text: POST_TEXT }),
          testNode("CustomCode", "code", { code: THEIRS }),
          card,
        ],
      }),
      testNode("Section", "brand", {
        lookBackground: "primary",
        content: [quote("on-brand"), testNode("Text", "text-on-brand", { text: POST_TEXT })],
      }),
    ];
    const { id, type, contract, descriptor } = CARD;
    await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        components: { [id]: { id, type, contract, descriptor } },
        drawings: { [ownDrawingKey(CARD, card.props)]: { html: THEIRS } },
        pages: [{ ...home, doc: { root: { props: {} }, content } }],
      },
      dir,
    );
  },
};
