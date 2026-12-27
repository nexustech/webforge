import { DEFAULT_THEME } from "@webforge/model";
import { THEME_VALUES_MARKER } from "@webforge/themes";
import * as tailwind from "tailwindcss";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSiteCss, createStyleCompiler } from "./css.js";
import { loadNodeResources } from "./node-resources.js";
import type { PipelineResources } from "./resources.js";

// Counts Tailwind's compiles, to tell a kept compiler from a new one.
vi.mock("tailwindcss", async (original) => {
  const actual = await original<typeof import("tailwindcss")>();
  return { ...actual, compile: vi.fn(actual.compile) };
});
const compile = vi.mocked(tailwind.compile);

let resources: PipelineResources;

beforeAll(async () => {
  resources = await loadNodeResources();
});

beforeEach(() => {
  compile.mockClear();
});

const options = (candidates: readonly string[]) => ({
  theme: DEFAULT_THEME,
  candidates,
  fontsUrl: "../fonts/",
});
const shownPage = ["btn", "p-4", "md:grid-cols-3"];
const wholeSite = [...shownPage, "skew-x-12", "hover:underline"];

describe("createStyleCompiler, asked again while its compiler is prepared (#945)", () => {
  it("prepares one compiler for more classes asked for meanwhile, each build exact", async () => {
    const styles = createStyleCompiler(resources);

    // The canvas's shown page, then the whole site's, before the first compile has answered.
    const [first, second] = await Promise.all([
      styles.css(options(shownPage)),
      styles.css(options(wholeSite)),
    ]);

    expect(compile).toHaveBeenCalledOnce();
    expect(first).toBe(await buildSiteCss(resources, options(shownPage)));
    expect(second).toBe(await buildSiteCss(resources, options(wholeSite)));
  });

  it("prepares another for fewer classes asked for meanwhile, so an exact build stays exact", async () => {
    const styles = createStyleCompiler(resources);

    const [first, second] = await Promise.all([
      styles.css(options(wholeSite)),
      styles.css(options(shownPage)),
    ]);

    expect(compile).toHaveBeenCalledTimes(2);
    expect(first).toBe(await buildSiteCss(resources, options(wholeSite)));
    expect(second).toBe(await buildSiteCss(resources, options(shownPage)));
  });

  it("keeps no compiler that failed to prepare: the next build prepares one again", async () => {
    const styles = createStyleCompiler(resources);
    compile.mockRejectedValueOnce(new Error("no stylesheet"));

    await expect(styles.css(options(shownPage))).rejects.toThrow("no stylesheet");
    const css = await styles.css(options(shownPage));

    expect(compile).toHaveBeenCalledTimes(2);
    expect(css).toBe(await buildSiteCss(resources, options(shownPage)));
  });
});

describe("a preview's text on a Background the theme has no text colour for (#2974)", () => {
  it("has its colour for a new Background, and a new theme colour, from the one compiler", async () => {
    const styles = createStyleCompiler(resources);
    const on = (name: string) => `text-(--wf-on-${name})!`;
    /** What the preview's page draws text on `name` in: the last to say so wins. */
    const colour = (css: string, name: string) =>
      css.slice(css.indexOf(THEME_VALUES_MARKER)).match(`--wf-on-${name}: (.*);`)?.[1];
    await styles.css(options(shownPage), true);

    const shade = await styles.css(options([...shownPage, on("primary-300")]), true);
    const light = options([...shownPage, on("primary-300"), on("primary--accent")]);
    const both = await styles.css(light, true);
    const { primary, accent } = DEFAULT_THEME.colors;
    const colors = { ...DEFAULT_THEME.colors, primary: { ...primary, l: 0.95 } };
    const pale = { ...colors, accent: { ...accent, l: 0.95 } };
    const recoloured = await styles.css(
      { ...light, theme: { ...DEFAULT_THEME, colors: pale } },
      true,
    );

    expect(compile).toHaveBeenCalledOnce();
    expect(colour(shade, "primary-300")).toMatch(/^oklch/);
    expect(colour(shade, "primary--accent")).toBeUndefined();
    expect(colour(both, "primary--accent")).toMatch(/^oklch/);
    expect(colour(recoloured, "primary--accent")).not.toBe(colour(both, "primary--accent"));
  });
});
