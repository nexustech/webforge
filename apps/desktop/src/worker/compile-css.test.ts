import {
  CANVAS_EMPTY_TEXT,
  CANVAS_EVEN_SECTIONS,
  CANVAS_SHOWN_CARD,
  canvasChild,
} from "@webforge/engine/puck-dom";
import {
  CARD_TURNS_CLASS,
  DEFAULT_THEME,
  escapeRegExp,
  MOVING_STRIP_CLASS,
  ONE_PLAN_CLASS,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
  PICTURE_STRIP_CLASS,
  TURNED_CARD_CLASS,
} from "@webforge/model";
import {
  createStyleCompiler as createStyleCompilerMock,
  type StyleResources,
} from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import type { CatalogueFont } from "@webforge/themes";
import { describe, expect, it, vi } from "vitest";
import type { CompileCssJob } from "../shared/export-worker-protocol.js";
import { createCompileCss } from "./compile-css.js";

// Timeouts (#1052): the first use of the worker's Node resources loads Tailwind, the image codecs
// and the fonts, and a build runs them: seconds alone, several times that on a busy machine. So
// these tests set their own timeouts.

// Counts the style compilers a worker makes, to tell a kept one from a new one (#945).
vi.mock("@webforge/pipeline", async (original) => {
  const actual = await original<typeof import("@webforge/pipeline")>();
  return { ...actual, createStyleCompiler: vi.fn(actual.createStyleCompiler) };
});
const createStyleCompiler = vi.mocked(createStyleCompilerMock);

/** One job, in a worker of its own. */
function compileCss(job: CompileCssJob, load: () => StyleResources | Promise<StyleResources>) {
  return createCompileCss(load)(job);
}

describe("compileCss", () => {
  it(
    "styles what the site's own components drew, but for a class that reaches past them (#2163)",
    async () => {
      const outcome = await compileCss(
        {
          type: "compile-css",
          theme: DEFAULT_THEME,
          candidates: ["btn"],
          ownCandidates: ["pt-[13px]", "[a:1/theme(--zz,*)]", "[body:has(&)]:hidden"],
          families: [],
        },
        loadNodeResources,
      );

      if (outcome.type !== "css") throw new Error(outcome.type);
      expect(outcome.css).toContain("padding-top: 13px");
      expect(outcome.css).not.toMatch(/1\/\*|body:has/);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "compiles the classes the site uses, the body's classes and the theme",
    async () => {
      const outcome = await compileCss(
        {
          type: "compile-css",
          theme: { ...DEFAULT_THEME, preset: "light" },
          candidates: ["btn", "text-4xl"],
          families: [],
        },
        loadNodeResources,
      );

      expect(outcome).toMatchObject({ type: "css" });
      if (outcome.type !== "css") return;
      expect(outcome.css).toContain(".btn");
      expect(outcome.css).toContain(".text-4xl");
      // The body classes of exported pages, so the canvas looks like the export.
      expect(outcome.bodyClass).toContain("bg-base-100");
      expect(outcome.css).toContain(".bg-base-100");
      // Fonts load through the main process's font scheme (2.2).
      expect(outcome.css).toContain('url("webforge-font://fonts/inter-latin-wght-normal.woff2")');
      // Classes the site doesn't use aren't compiled.
      expect(outcome.css).not.toContain(".text-9xl");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "stripes the canvas's sections, in Puck's wrappers, as the theme stripes the page's (A19)",
    async () => {
      const outcome = await compileCss(
        {
          type: "compile-css",
          theme: { ...DEFAULT_THEME, preset: "light", sections: { rhythm: "alternating" } },
          candidates: [],
          families: [],
        },
        loadNodeResources,
      );

      expect(outcome).toMatchObject({ type: "css" });
      if (outcome.type !== "css") return;
      const css = outcome.css.replace(/\s+/g, " ");
      expect(css).toContain(
        `${CANVAS_EVEN_SECTIONS}:not([data-theme]) { background-color: var(--color-base-200); }`,
      );
      expect(css).toContain("#main > section:nth-child(even of section):not([data-theme])");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "gives the canvas's turning cards their colours, in Puck's wrappers, a single plan its width and rows' pictures their sides, only where a row has them (#1641, #1589, #1635)",
    async () => {
      const compiled = async (candidates: string[]) => {
        const outcome = await compileCss(
          {
            type: "compile-css",
            theme: { ...DEFAULT_THEME, preset: "light" },
            candidates,
            families: [],
          },
          loadNodeResources,
        );
        return outcome.type === "css" ? outcome.css.replace(/\s+/g, "") : "";
      };
      const css = await compiled([
        CARD_TURNS_CLASS,
        TURNED_CARD_CLASS,
        ONE_PLAN_CLASS,
        PICTURE_ROWS_CLASS,
        PICTURE_ROWS_RIGHT_CLASS,
      ]);
      // Without its spaces, which Tailwind writes its own way.
      expect(css).toContain(
        `:nth-child(3n+1of${canvasChild(TURNED_CARD_CLASS).replace(/\s/g, "")})`,
      );
      expect(css).toContain(`:nth-child(3n+1of.${TURNED_CARD_CLASS})`);
      expect(css).toContain(`:nth-last-child(1of${CANVAS_SHOWN_CARD.replace(/\s/g, "")})`);
      expect(css).toContain(CANVAS_EMPTY_TEXT.replace(/\s/g, ""));
      for (const row of [
        `.${PICTURE_ROW_CLASS}`,
        canvasChild(PICTURE_ROW_CLASS),
        canvasChild(PICTURE_PLACE_CLASS),
      ]) {
        const selector = row.replace(/\s/g, "");
        // Tailwind writes `even` as `2n`.
        expect(css).toMatch(new RegExp(`nth-child\\((2n|even)of${escapeRegExp(selector)}\\)`));
        expect(css).toMatch(new RegExp(`nth-child\\((2n\\+1|odd)of${escapeRegExp(selector)}\\)`));
      }
      const without = await compiled(["text-body"]);
      expect(without).not.toContain("--wf-picture-side");
      expect(without).not.toContain("--wf-turn");
      expect(without).not.toContain(ONE_PLAN_CLASS);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "counts a row's pictures in Puck's wrappers, those a visitor would see, only where a Gallery has one (#1667)",
    async () => {
      const compiled = async (candidates: string[]) => {
        const outcome = await compileCss(
          { type: "compile-css", theme: DEFAULT_THEME, candidates, families: [] },
          loadNodeResources,
        );
        return outcome.type === "css" ? outcome.css.replace(/\s+/g, "") : "";
      };
      const css = await compiled([PICTURE_STRIP_CLASS]);
      expect(css).toContain(`.${PICTURE_STRIP_CLASS}`);
      for (const count of [3, 7]) {
        expect(css).toContain(
          `:has(>:nth-child(${count}of${CANVAS_SHOWN_CARD.replace(/\s/g, "")})){--wf-count:${count};}`,
        );
      }
      expect(await compiled(["text-body"])).not.toContain("--wf-count");
    },
    scaledTestTimeout(120_000),
  );

  it(
    "never draws a moving strip in one line before its script on the canvas, where none runs (#2093)",
    async () => {
      const compiled = async (candidates: string[]) => {
        const outcome = await compileCss(
          { type: "compile-css", theme: DEFAULT_THEME, candidates, families: [] },
          loadNodeResources,
        );
        return outcome.type === "css" ? outcome.css : "";
      };
      const css = await compiled([MOVING_STRIP_CLASS]);
      expect(css).toContain("[data-wf-strip-window]");
      expect(css).not.toContain("scripting");
      expect(await compiled(["text-body"])).not.toContain("data-wf-strip");
    },
    scaledTestTimeout(120_000),
  );

  it(
    "declares a downloaded family the job names, as the export would (2.2)",
    async () => {
      const comic: CatalogueFont = {
        id: "comic-neue",
        family: "Comic Neue",
        category: "handwriting",
        fallback: "serif",
        licence: "OFL-1.1",
        variable: false,
        weights: [400],
        styles: ["normal"],
        package: "@fontsource/comic-neue",
        version: "5.3.0",
        files: [
          {
            file: "comic-neue-latin-400-normal.woff2",
            subset: "latin",
            style: "normal",
            weight: 400,
            unicodeRange: "U+0000-00FF",
            bytes: 4,
            sha256: "0".repeat(64),
          },
        ],
      };
      const theme = {
        ...DEFAULT_THEME,
        preset: "light",
        fonts: { ...DEFAULT_THEME.fonts, heading: { family: "Comic Neue", fallback: "serif" } },
      } as const;

      const outcome = await compileCss(
        { type: "compile-css", theme, candidates: [], families: [comic] },
        loadNodeResources,
      );

      expect(outcome.type === "css" ? outcome.css : "").toContain(
        'url("webforge-font://fonts/comic-neue-latin-400-normal.woff2")',
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "compiles the whole site's classes after the shown page's as a fresh worker would (#945)",
    async () => {
      const theme = { ...DEFAULT_THEME, preset: "light" } as const;
      const job = (candidates: string[]): CompileCssJob => ({
        type: "compile-css",
        theme,
        candidates,
        families: [],
      });
      const compile = createCompileCss(loadNodeResources);
      createStyleCompiler.mockClear();

      // The shown page's, then the whole site's while the first is compiled (#895).
      const [shown, site] = await Promise.all([
        compile(job(["btn"])),
        compile(job(["btn", "text-4xl"])),
      ]);
      // An edit that removes a class.
      const edited = await compile(job(["text-4xl"]));
      // One for the worker, however close together its first jobs came.
      expect(createStyleCompiler).toHaveBeenCalledOnce();

      expect(shown).toEqual(await compileCss(job(["btn"]), loadNodeResources));
      expect(site).toEqual(await compileCss(job(["btn", "text-4xl"]), loadNodeResources));
      expect(edited).toEqual(await compileCss(job(["text-4xl"]), loadNodeResources));
    },
    scaledTestTimeout(60_000),
  );

  it(
    "reports a failure without details, and loads its resources again for the next job",
    async () => {
      const load = vi
        .fn<() => Promise<StyleResources>>()
        .mockRejectedValueOnce(new Error("no resources"))
        .mockImplementation(loadNodeResources);
      const compile = createCompileCss(load);
      const job: CompileCssJob = {
        type: "compile-css",
        theme: { ...DEFAULT_THEME, preset: "light" },
        candidates: ["btn"],
        families: [],
      };

      expect(await compile(job)).toEqual({ type: "css-failed" });
      expect(await compile(job)).toMatchObject({ type: "css" });
    },
    scaledTestTimeout(60_000),
  );

  it("reports a failure without details", async () => {
    const outcome = await compileCss(
      {
        type: "compile-css",
        theme: { ...DEFAULT_THEME, preset: "light" },
        candidates: [],
        families: [],
      },
      () => Promise.reject(new Error("no resources")),
    );

    expect(outcome).toEqual({ type: "css-failed" });
  });
});
