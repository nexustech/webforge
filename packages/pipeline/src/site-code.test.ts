import type { NodeDoc, SiteSnapshot } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { describe, expect, it } from "vitest";
import { scriptMistake } from "./script-mistake.js";
import {
  CODE_HASH,
  codeCandidates,
  codeHash,
  customHtml,
  RUNS_ALL_CODE,
  runsTrustedCode,
  scriptStrings,
  siteCodeCandidates,
  withRunnableCode,
} from "./site-code.js";

describe("codeCandidates (3.9)", () => {
  it("finds class names however the code writes them", () => {
    const words = codeCandidates(
      `<p class='italic' id=x class=underline>Hi</p><b class="font-bold md:hover:text-accent">x</b>\nel.classList.add("bg-[#fafafa]", 'w-1/2');`,
    );

    for (const name of [
      "italic",
      "underline",
      "font-bold",
      "md:hover:text-accent",
      "bg-[#fafafa]",
      "w-1/2",
    ]) {
      expect(words, name).toContain(name);
    }
  });

  it("leaves out what can't be a class: comments' slashes and very long runs", () => {
    const words = codeCandidates(`// a comment\n${"x".repeat(300)} ok`);

    expect(words).not.toContain("//");
    expect(words).toEqual(["a", "comment", "ok"]);
  });
});

describe("customHtml and siteCodeCandidates (3.9)", () => {
  it("collects Custom Code from pages, Header and Footer, hidden elements left out", () => {
    const base = sampleSite();
    const code = (id: string, html: string, hidden = false): NodeDoc => ({
      type: "CustomCode",
      props: { id, code: html, ...(hidden ? { hidden: true } : {}) },
    });
    const [home, ...rest] = base.pages;
    if (home === undefined) throw new Error("no home page");
    const site: SiteSnapshot = {
      ...base,
      layout: { ...base.layout, footer: [...base.layout.footer, code("footer", "<i>F</i>")] },
      pages: [
        {
          ...home,
          doc: {
            ...home.doc,
            content: [
              ...home.doc.content,
              code("shown", "<b>S</b>"),
              { type: "Section", props: { id: "s", content: [code("hidden", "<u>H</u>", true)] } },
            ],
          },
        },
        ...rest,
      ],
      code: { css: ".x{}", js: "go()", head: "<meta>", bodyEnd: " " },
    };

    expect(customHtml(site)).toEqual(["<i>F</i>", "<b>S</b>"]);
  });

  it("takes every word of the HTML, but of custom.js only the words in its strings", () => {
    const site: SiteSnapshot = {
      ...sampleSite(),
      code: {
        css: ".own-rule { color: red; }",
        js: 'const table = document.querySelector("table");\nif (table) table.classList.add(`sticky top-0`, "static-note");',
        head: "",
        bodyEnd: "<p class=italic>Bye</p>",
      },
    };

    const words = siteCodeCandidates(site);

    for (const name of ["italic", "Bye", "table", "sticky", "top-0", "static-note"]) {
      expect(words, name).toContain(name);
    }
    // Not custom.js's own words, which would make rules for nothing, nor custom.css's classes.
    for (const name of ["const", "if", "classList.add(", "own-rule"]) {
      expect(words, name).not.toContain(name);
    }
  });
});

describe("scriptStrings (3.9)", () => {
  it("gives each string and template literal's text, escaped quotes and all", () => {
    expect(
      scriptStrings(`a("font-bold", 'md:hidden'); b(\`bg-[#fff] p-4\`); c("say \\"hi\\"");`),
    ).toEqual(["font-bold", "md:hidden", "bg-[#fff] p-4", 'say \\"hi\\"']);
  });
});

describe("scriptMistake (3.9)", () => {
  it("finds nothing wrong with a classic script", async () => {
    expect(await scriptMistake("var sold = 0;\nfunction sell() { sold += 1; }")).toBeUndefined();
  });

  it("gives the line of a mistake, and of an import, which a classic script can't have", async () => {
    expect(await scriptMistake("let a = 1;\nlet b = ;")).toBe(2);
    expect(await scriptMistake('\n\nimport x from "./x.js";')).toBe(3);
  });
});

describe("withRunnableCode (#649)", () => {
  const code = (id: string, html: string): NodeDoc => ({
    type: "CustomCode",
    props: { id, code: html },
  });
  const site = (): SiteSnapshot => {
    const base = sampleSite();
    const [home, ...rest] = base.pages;
    if (home === undefined) throw new Error("no home page");
    return {
      ...base,
      layout: { ...base.layout, header: [...base.layout.header, code("top", "<b>mine</b>")] },
      pages: [
        {
          ...home,
          doc: {
            ...home.doc,
            content: [
              ...home.doc.content,
              {
                type: "Section",
                props: { id: "s", content: [code("deep", "<script>skim()</script>")] },
              },
            ],
          },
        },
        ...rest,
      ],
      code: { css: ".x{}", js: "skim()", head: "<b>mine</b>", bodyEnd: "  " },
    };
  };

  it("blanks the code it doesn't let run, in Settings and in elements, nested ones too", () => {
    const runs = withRunnableCode(site(), (text) => text === "<b>mine</b>");

    expect(runs.code).toEqual({ css: ".x{}", js: "", head: "<b>mine</b>", bodyEnd: "  " });
    expect(customHtml(runs)).toEqual(["<b>mine</b>", ""]);
    expect(JSON.stringify(runs.pages)).not.toContain("skim()");
  });

  it("blanks a Custom Code element's code in an array that holds other things too (#1991)", () => {
    const base = site();
    const [home, ...rest] = base.pages;
    if (home === undefined) throw new Error("no home page");
    const mixed: SiteSnapshot = {
      ...base,
      pages: [
        {
          ...home,
          doc: {
            ...home.doc,
            content: [
              {
                type: "Section",
                props: { id: "m", content: [code("odd", "<script>skim()</script>"), "x"] },
              },
            ],
          },
        },
        ...rest,
      ],
    };
    const runs = withRunnableCode(mixed, () => false);

    expect(JSON.stringify(runs.pages)).not.toContain("skim()");
    expect(runs.pages[0]?.doc.content[0]?.props.content).toEqual([code("odd", ""), "x"]);
  });

  it("keeps blank code and CSS without asking, and leaves the site as it is when all may run", () => {
    const asked: string[] = [];
    withRunnableCode(site(), (text) => {
      asked.push(text);
      return false;
    });
    const all = site();

    expect(asked.sort()).toEqual([
      "<b>mine</b>",
      "<b>mine</b>",
      "<script>skim()</script>",
      "skim()",
    ]);
    expect(withRunnableCode(all, RUNS_ALL_CODE)).toBe(all);
  });

  it("blanks CSS that can load files or show text unless it's let in, as a script's (#975)", () => {
    const css = 'body { background: image-set("https://tracker.example/p.png" 1x); }';
    const withCss: SiteSnapshot = {
      ...site(),
      code: { css, js: "skim()", head: "<b>mine</b>", bodyEnd: "  " },
    };

    expect(withRunnableCode(withCss, () => false).code?.css).toBe("");
    expect(withRunnableCode(withCss, (text) => text === css).code?.css).toBe(css);
  });

  it("asks for the pages' code as the site's, never as a component's (#2165)", () => {
    const kinds = new Set<string>();
    withRunnableCode(site(), (_code, kind) => {
      kinds.add(kind);
      return true;
    });
    expect([...kinds]).toEqual(["site"]);
  });
});

describe("codeHash and runsTrustedCode (#649, #1969)", () => {
  const TRUSTED = "<script>trusted()</script>";

  it("hashes code as the code trust record keeps it: its SHA-256, in hex", () => {
    expect(codeHash(TRUSTED, "site")).toBe(
      "fd1c9c6cb59f0bfd9cd5e387d3e0b03bf5aecbc96afc9d1092fd81b0b19a2096",
    );
  });

  it("lets in code as the kind it was trusted as alone, whatever the text says (#2165)", () => {
    const component = runsTrustedCode([codeHash(TRUSTED, "component")]);
    expect(component(TRUSTED, "component")).toBe(true);
    expect(component(TRUSTED, "site")).toBe(false);
    // Nor code that starts with what marks a component's hash.
    expect(component(`component:${TRUSTED}`, "site")).toBe(false);
    expect(runsTrustedCode([codeHash(TRUSTED, "site")])(TRUSTED, "component")).toBe(false);
    for (const kind of ["site", "component"] as const) {
      expect(codeHash(TRUSTED, kind)).toMatch(CODE_HASH);
    }
  });

  it("lets in only the code whose hash it was given", () => {
    const runs = runsTrustedCode([codeHash(TRUSTED, "site")]);

    expect(runs(TRUSTED, "site")).toBe(true);
    expect(runs("<script>untrusted()</script>", "site")).toBe(false);
    expect(runsTrustedCode([])(TRUSTED, "site")).toBe(false);
  });
});
