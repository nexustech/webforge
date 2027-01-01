import type { SiteWeights } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { notMeasuredLines, pageSizeLines } from "./page-size-lines.js";

const weight = (path: string, title: string, total: number): SiteWeights["pages"][number] => ({
  path,
  title,
  total,
  later: 0,
  largest: { kind: "html", bytes: total },
  firstView: { bytes: total, largest: { kind: "html", bytes: total } },
  fonts: [],
});
const sizesOf = (untrusted: boolean, other: boolean): SiteWeights => ({
  pages: [],
  leftOut: { untrusted, other },
});
const script = { kind: "code", part: "js", text: "skim()" } as const;

describe("the export report's page sizes (#2286)", () => {
  it("lists each page by its title, heaviest first, and one with none by its file", () => {
    const pages = [
      weight("404", "Not found", 90_000),
      weight("index", "Home", 470_000),
      weight("about", " ", 300_000),
      weight("blog/tag/news", "Posts tagged News", 200_000),
    ];
    expect(pageSizeLines({ ...sizesOf(false, false), pages }, [])).toEqual({
      pages: [
        "“Home”: 470 KB",
        "“about.html”: 300 KB",
        "“Posts tagged News”: 200 KB",
        "“Not found”: 90 KB",
      ],
      notMeasured: [],
    });
  });

  it("says that items weren't measured, and why", () => {
    const code = "Some items weren't measured, as you haven't chosen to keep their code.";
    const other = "Some items weren't measured, as they won't be on your website.";
    expect(notMeasuredLines(sizesOf(false, false), [])).toEqual([]);
    expect(notMeasuredLines(sizesOf(true, true), [script])).toEqual([code, other]);
    expect(notMeasuredLines(sizesOf(false, false), [script])).toEqual([code]);
    // A component's is the build's to say.
    const component = {
      kind: "component",
      name: "Rota",
      place: "element",
      on: "header",
      nodeId: "rota",
      text: "x",
    } as const;
    expect(notMeasuredLines(sizesOf(false, false), [component])).toEqual([]);
  });
});
