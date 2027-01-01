import { createSite, type NodeDoc, type SiteWeights } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { codeLeftOut, notMeasuredLines, pageSizeLines } from "./page-size-lines.js";

const site = () =>
  createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Not found" });

const weight = (path: string, total: number): SiteWeights["pages"][number] => ({
  path,
  total,
  later: 0,
  largest: { kind: "html", bytes: total },
  firstView: { bytes: total, largest: { kind: "html", bytes: total } },
  fonts: [],
});

describe("the export report's page sizes (#2286)", () => {
  it("lists each page by its title, heaviest first", () => {
    const sizes: SiteWeights = {
      pages: [weight("404", 90_000), weight("index", 470_000), weight("blog/all", 200_000)],
      leftOut: { untrusted: 0, other: 0 },
    };
    expect(pageSizeLines(sizes, site(), 0)).toEqual({
      // The Blog's own list has no title in the site: its path.
      pages: ["“Home”: 470 KB", "“blog/all”: 200 KB", "“Not found”: 90 KB"],
      notMeasured: [],
    });
  });

  it("says how many items weren't measured, and why", () => {
    const sizes = (untrusted: number, other: number): SiteWeights => ({
      pages: [],
      leftOut: { untrusted, other },
    });
    expect(notMeasuredLines(sizes(0, 0), 0)).toEqual([]);
    expect(notMeasuredLines(sizes(1, 1), 1)).toEqual([
      "2 items weren't measured, as you haven't chosen to keep their code.",
      "1 item wasn't measured, as it won't be on your website.",
    ]);
    expect(notMeasuredLines(sizes(0, 0), 1)).toEqual([
      "1 item wasn't measured, as you haven't chosen to keep its code.",
    ]);
  });

  it("counts the code an export left blank, but no address it allows", () => {
    const withCode = site();
    withCode.code.js = "skim()";
    withCode.settings.allowedExternalUrls = ["https://cdn.example.com/"];
    const custom: NodeDoc = { type: "CustomCode", props: { id: "map", code: "<b>map</b>" } };
    withCode.pages[withCode.homePageId]?.doc.content.push(custom);
    expect(codeLeftOut(withCode, () => true)).toBe(0);
    expect(codeLeftOut(withCode, (text) => text !== "skim()")).toBe(1);
    expect(codeLeftOut(withCode, () => false)).toBe(2);
  });
});
