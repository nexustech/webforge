import { createSite, type NodeDoc, type PageId, type SharedSectionId } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { codeLeftOut } from "./code-left-out.js";

const site = () =>
  createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Not found" });

describe("the code a build leaves out of the sizes (#2286)", () => {
  const custom: NodeDoc = { type: "CustomCode", props: { id: "map", code: "<b>map</b>" } };

  it("is what isn't kept, but no address the site allows", () => {
    const withCode = site();
    withCode.code.js = "skim()";
    withCode.settings.allowedExternalUrls = ["https://cdn.example.com/"];
    withCode.pages[withCode.homePageId]?.doc.content.push(custom);
    const texts = (keeps: (text: string) => boolean) =>
      codeLeftOut(withCode, keeps).map(({ text }) => text);
    expect(texts(() => true)).toEqual([]);
    expect(texts((text) => text !== "skim()")).toEqual(["skim()"]);
    expect(texts(() => false)).toEqual(["skim()", "<b>map</b>"]);
  });

  it("is none of a draft's, nor of a shared section no page shows", () => {
    const withCode = site();
    const home = withCode.pages[withCode.homePageId];
    if (home === undefined) throw new Error("no home page");
    const draft = "draft" as PageId;
    withCode.pages[draft] = {
      ...home,
      id: draft,
      slug: "draft",
      settings: { ...home.settings, draft: true },
      doc: { ...home.doc, content: [custom] },
    };
    withCode.pageOrder.push(draft);
    const shared = "unplaced" as SharedSectionId;
    withCode.sharedSections[shared] = {
      id: shared,
      name: "Map",
      section: testNode("Section", "s", { content: [custom] }),
    };
    expect(codeLeftOut(withCode, () => false)).toEqual([]);
  });
});
