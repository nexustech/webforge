import { scaledTestTimeout } from "@webforge/test-run";
import { shortLimit } from "@webforge/test-run/limits";
import { describe, expect, it } from "vitest";
import type { StoredComponent } from "./components.js";
import type { NodeDoc } from "./documents.js";
import type { CollectionId, SharedSectionId } from "./ids.js";
import {
  cssNeedsTrust,
  OWN_CODE_FIELDS,
  ownCodeIn,
  siteCodePieces,
  withKeptCode,
} from "./site-code-pieces.js";
import { testComponent, testNode, testSite } from "./testing.js";

const HOURS = "shared-hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;

const code = (id: string, text: string, extra: Record<string, unknown> = {}): NodeDoc =>
  testNode("CustomCode", id, { code: text, ...extra });

/**
 * A site with code in Settings, in the Header, on the home page, hidden, in a shared section and in
 * the Blog's design.
 */
function site() {
  const base = testSite(
    [
      testNode("Section", "s", {
        content: [code("deep", "<script>skim()</script>"), code("off", "x", { hidden: true })],
      }),
    ],
    { layout: { header: [code("top", "<b>top</b>")], footer: [code("blank", "  ")] } },
  );
  return {
    ...base,
    code: { css: ".x {}", js: "go()", head: "", bodyEnd: "<i>end</i>" },
    settings: {
      ...base.settings,
      allowedExternalUrls: ["https://a.example/", "https://b.example/x"],
    },
    sharedSections: {
      [HOURS]: { id: HOURS, name: "Hours", section: code("shared", "<u>hours</u>") },
    },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog" as const,
        name: "Blog",
        folder: "blog",
        fields: [],
        design: { before: [], after: [code("design", "<s>every post</s>")] },
      },
    },
  };
}

describe("siteCodePieces (#649)", () => {
  it("lists the code that runs: Settings' parts, the elements the export draws, the allow-list", () => {
    const doc = site();

    expect(siteCodePieces(doc)).toEqual([
      { kind: "code", part: "bodyEnd", text: "<i>end</i>" },
      { kind: "code", part: "js", text: "go()" },
      { kind: "element", on: "header", nodeId: "top", text: "<b>top</b>" },
      { kind: "element", on: doc.homePageId, nodeId: "deep", text: "<script>skim()</script>" },
      { kind: "element", on: HOURS, nodeId: "shared", text: "<u>hours</u>" },
      // The Blog's design, once, on every post (#936).
      { kind: "element", on: BLOG, nodeId: "design", text: "<s>every post</s>" },
      { kind: "allowList", text: "https://a.example/\nhttps://b.example/x" },
    ]);
  });
});

describe("the site's own components among the code to confirm (C5, #2163)", () => {
  it("lists each one the export draws, once, by its first element; none unused, hidden or blank", () => {
    const [card, unused, off, blank] = ["card", "unused", "off", "blank"].map((name) =>
      testComponent(name.padEnd(16, "0"), { label: name }),
    ) as [StoredComponent, StoredComponent, StoredComponent, StoredComponent];
    const doc = testSite(
      [
        testNode(off.type, "o", { hidden: true }),
        testNode("Section", "s", { content: [testNode(card.type, "first")] }),
        testNode(card.type, "second"),
        testNode(blank.type, "b"),
      ],
      {
        components: {
          [card.id]: { ...card, source: "card()" },
          [unused.id]: unused,
          [off.id]: off,
          [blank.id]: { ...blank, source: " " },
        },
      },
    );

    expect(siteCodePieces(doc)).toEqual([
      {
        kind: "component",
        name: "card",
        place: "element",
        on: doc.homePageId,
        nodeId: "first",
        text: "card()",
      },
    ]);
    expect(siteCodePieces(withKeptCode(doc, () => false))).toEqual([]);
  });

  it("names one with nothing in it that turns or hides the words round it", () => {
    const card = testComponent("card000000000000", { label: "Price\n\u202Ecard" });
    const doc = testSite([testNode(card.type, "one")], { components: { [card.id]: card } });
    expect(siteCodePieces(doc)).toMatchObject([{ name: "Price card" }]);
  });
});

describe("ownCodeIn (#1995)", () => {
  it("gives the code a kind with code of its own holds, and its field", () => {
    expect(OWN_CODE_FIELDS).toEqual({ CustomCode: "code" });
    expect(ownCodeIn(code("c", "<b>hi</b>"))).toEqual({ field: "code", code: "<b>hi</b>" });
  });

  it("gives none for another kind, a value that isn't text, or a name every object has", () => {
    expect(ownCodeIn(testNode("Text", "t", { code: "<b>hi</b>" }))).toBeUndefined();
    expect(ownCodeIn(testNode("CustomCode", "c", { code: 3 }))).toBeUndefined();
    expect(ownCodeIn(testNode("CustomCode", "c", {}))).toBeUndefined();
    expect(ownCodeIn(testNode("constructor", "c", { code: "x" }))).toBeUndefined();
  });
});

describe("withKeptCode (#649)", () => {
  it("blanks the code it doesn't keep, in Settings and in elements anywhere, and keeps the rest", () => {
    const doc = site();
    const kept = withKeptCode(doc, (text) => text === "<b>top</b>" || text === "go()");

    expect(kept.code).toEqual({ css: ".x {}", js: "go()", head: "", bodyEnd: "" });
    expect(siteCodePieces(kept).map((piece) => piece.text)).toEqual([
      "go()",
      "<b>top</b>",
      "https://a.example/\nhttps://b.example/x",
    ]);
    // Hidden elements too, should Layers show them again; the original is untouched.
    expect(JSON.stringify(kept)).not.toContain('"code":"x"');
    expect(JSON.stringify(doc)).toContain('"code":"x"');
    // The Blog's design's too (#936), which every post draws.
    expect(JSON.stringify(kept)).not.toContain("every post");
    expect(siteCodePieces(doc)).toHaveLength(7);
  });

  it("blanks a site's own component's source it doesn't keep, whatever the file says is kept (C1)", () => {
    // A hostile file: one says it was kept, one says it wasn't. Neither is trust (ADR 0028 point 2).
    const said = testComponent("saidkept00000000", { label: "Said kept" });
    const unsaid = testComponent("notkept000000000", { label: "Not kept" });
    const doc = {
      ...testSite(),
      components: {
        [said.id]: { ...said, source: "export default () => 'said'", kept: true },
        [unsaid.id]: { ...unsaid, source: "export default () => 'unsaid'" },
      },
    };

    const none = withKeptCode(doc, () => false);
    expect(Object.values(none.components).map((component) => component.source)).toEqual(["", ""]);
    // What each says of itself stays, so the list of components is the same.
    expect(none.components[said.id]?.descriptor).toEqual(said.descriptor);
    expect(none.components[said.id]?.kept).toBe(true);

    const one = withKeptCode(doc, (text) => text.includes("unsaid"));
    expect(one.components[said.id]?.source).toBe("");
    expect(one.components[unsaid.id]?.source).toBe("export default () => 'unsaid'");
    expect(doc.components[said.id]?.source).toBe("export default () => 'said'");
  });

  it("asks for a component's source as a component's, and all else as the site's (#2165)", () => {
    const card = { ...testComponent("card000000000000"), source: "card()" };
    const asked = new Map<string, string>();
    const doc = { ...site(), components: { [card.id]: card } };
    withKeptCode(doc, (text, kind) => {
      asked.set(text, kind);
      return true;
    });
    expect(asked.get("card()")).toBe("component");
    asked.delete("card()");
    expect(new Set(asked.values())).toEqual(new Set(["site"]));
  });

  it("never asks about blank code", () => {
    const asked: string[] = [];
    withKeptCode(site(), (text) => {
      asked.push(text);
      return true;
    });

    expect(asked).not.toContain("");
    expect(asked).not.toContain("  ");
  });
});

describe("the site's CSS, when it can load or show something (#975)", () => {
  const TRACKER = 'body { background: image-set("https://tracker.example/p.png" 1x); }';
  const ESCAPED = String.raw`body { background: \75rl(https://tracker.example/p.png); }`;

  it("needs the owner's yes when it names a file or an address, imports, escapes or sets content", () => {
    for (const css of [
      TRACKER,
      ESCAPED,
      ".a { background: url(media/a.jpg) }",
      '@import "theme.css";',
      '@font-face { src: src("x.woff2") }',
      ".a { background: URL(//cdn.example/a.png) }",
      '.phone::after { content: "0800 000 000" }',
      '.phone::after{content :"x"}',
      '.phone::after { /**/content: "x" }',
      '.phone::after { content/* a comment */: "x" }',
    ]) {
      expect(cssNeedsTrust(css), css).toBe(true);
    }
  });

  it("needs the owner's yes when it prints a string some other way: list markers, counter styles", () => {
    for (const css of [
      'li { list-style-type: "Call 0800 000 000 for refunds: " }',
      "ul { list-style: inside 'Call us: ' }",
      'ul { list-style: /* ; */ "x" }',
      "@counter-style call { system: cyclic; symbols: square; }",
      'x { symbols: "1" "2" }',
      "x { prefix: 'Ref ' }",
      'x { suffix: ": " }',
      'p { text-overflow: "… call 0800 000 000" }',
      `q { quotes: "«" "»" }`,
      'p { hyphenate-character: "x" }',
      'ol { LIST-STYLE-TYPE: "x" }',
    ]) {
      expect(cssNeedsTrust(css), css).toBe(true);
    }
  });

  // A pattern that backtracks on it runs past this test's own limit, which fails it; nothing reads a
  // clock, which a busy machine stretches (#1052).
  it(
    "reads 200 KB of property names without a value's end, within its limit",
    () => {
      const css = "list-style:".repeat(20_000);

      expect(cssNeedsTrust(css)).toBe(false);
    },
    scaledTestTimeout(
      shortLimit(5_000, "a speed check: a pattern that backtracks takes 15 s, this one 5 ms"),
    ),
  );

  it("never asks about CSS that only changes how the site looks", () => {
    for (const css of [
      "",
      ".hero { color: oklch(60% 0.1 200); padding: 2rem; }",
      ".row { display: flex; align-content: center; justify-content: space-between; }",
      ":root { --gap: calc(1rem + 2px); }",
      "ul { list-style: disc; } ol { list-style-type: upper-roman; } .menu { list-style: none; }",
      "ul.ticks { list-style: square inside; }",
      "p { text-overflow: ellipsis; overflow: hidden; }",
      '.title { font-family: "Inter", sans-serif; }',
    ]) {
      expect(cssNeedsTrust(css), css).toBe(false);
    }
  });

  it("is a piece of code to confirm, which a build leaves out unless kept", () => {
    const doc = { ...site(), code: { ...site().code, css: TRACKER } };

    expect(siteCodePieces(doc)).toContainEqual({ kind: "code", part: "css", text: TRACKER });
    expect(withKeptCode(doc, () => false).code.css).toBe("");
    expect(withKeptCode(doc, (text) => text === TRACKER).code.css).toBe(TRACKER);
  });

  it("isn't asked about, and stays, when it only changes how the site looks", () => {
    const asked: string[] = [];
    const doc = site();
    const kept = withKeptCode(doc, (text) => {
      asked.push(text);
      return false;
    });

    expect(siteCodePieces(doc).map((piece) => piece.kind === "code" && piece.part)).not.toContain(
      "css",
    );
    expect(kept.code.css).toBe(".x {}");
    expect(asked).not.toContain(".x {}");
  });
});
