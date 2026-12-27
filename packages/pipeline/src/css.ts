import { type ThemeTokens, textOnNamesIn, unescapeHtml } from "@webforge/model";
import {
  type CatalogueFont,
  type FontFace,
  fontFacesFor,
  themeCss,
  themeShape,
  themeValuesCss,
  usesAccentFont,
} from "@webforge/themes";
import { compile } from "tailwindcss";
import { createOwnClassGate, type OwnClassGate } from "./own-class-gate.js";
import type { PipelineResources } from "./resources.js";

/** The resources compiling CSS needs: no image codecs, and no font bytes. */
export type StyleResources = Pick<PipelineResources, "stylesheets" | "daisyui" | "daisyuiTheme">;

/** Options of {@link buildSiteCss}. */
export type SiteCssOptions = {
  /** The site's theme (2.1): its daisyUI theme, fonts, type scale and spacing. */
  readonly theme: ThemeTokens;
  /** Classes found in the site's HTML. */
  readonly candidates: readonly string[];
  /**
   * Classes in what the site's own components drew (C5): someone else's code wrote them, so each
   * joins the others only once it's checked by what it compiles to ({@link createOwnClassGate}).
   */
  readonly ownCandidates?: readonly string[];
  /** Path from the CSS file to the fonts folder, e.g. `../fonts/`. */
  readonly fontsUrl: string;
  /** The font families there are files for; see {@link PipelineResources.fonts}. */
  readonly fonts?: readonly CatalogueFont[];
  /**
   * More places whose every second section is striped, besides the exported page: the canvas's,
   * for the canvas's CSS only (`themeCss`'s `evenSections`, A19). An export gives none.
   */
  readonly evenSections?: readonly string[];
  /**
   * More selectors of a card taking its turn of the theme's colours, besides the exported page's:
   * the canvas's, for the canvas's CSS only (`themeCss`'s `turningCards`, #1641).
   */
  readonly turningCards?: readonly string[];
  /**
   * More selectors of a row with a picture, besides the exported page's: the canvas's, for the
   * canvas's CSS only (`themeCss`'s `pictureRows`, #1635).
   */
  readonly pictureRows?: readonly string[];
  /**
   * More selectors of a row's child that a visitor sees, besides the exported page's: the canvas's,
   * for the canvas's CSS only (`themeCss`'s `shownCards`, #1589).
   */
  readonly shownCards?: readonly string[];
  /**
   * More selectors of what's only in a rich text with nothing in it, besides the exported page's:
   * the canvas's, for the canvas's CSS only (`themeCss`'s `emptyTexts`, #1589).
   */
  readonly emptyTexts?: readonly string[];
  /**
   * The custom properties the site's own `custom.css` reads (6.8, `cssVariablesUsed`): the theme's
   * that no class uses are kept for it, as a look moved to CSS needs them (`--text-xl`).
   */
  readonly keptVariables?: readonly string[];
};

/**
 * A rule that reads `variables`, so Tailwind keeps the theme's among them, which it otherwise
 * leaves out when no class uses them (6.8). Its one property is the stylesheet's own and means
 * nothing to a page. Names that aren't plain are left out.
 */
function keptVariablesRule(variables: readonly string[]): string {
  const plain = variables.filter((name) => /^--[\w-]+$/.test(name));
  if (plain.length === 0) return "";
  return [
    "/* The theme's variables the site's own stylesheet (custom.css) uses, kept for it. */",
    "@layer theme {",
    "  :root {",
    `    --wf-custom-css-uses: ${plain.map((name) => `var(${name})`).join(" ")};`,
    "  }",
    "}",
  ].join("\n");
}

/**
 * An `@font-face` for each of `faces` (2.2): a variable font's weight range, and the subset's
 * characters, so a browser loads only the files a page's text needs. Every value comes from the
 * catalogue's schema, so none can carry other CSS.
 */
function fontFaces(faces: readonly FontFace[], fontsUrl: string): string {
  return faces
    .map(
      (face) => `@font-face {
  font-family: "${face.family}";
  font-style: ${face.style};
  font-weight: ${typeof face.weight === "number" ? face.weight : face.weight.join(" ")};
  font-display: swap;
  src: url("${fontsUrl}${face.file}") format("woff2");
  unicode-range: ${face.unicodeRange.replaceAll(",", ", ")};
}`,
    )
    .join("\n");
}

/**
 * The Backgrounds the site has text on that the theme has no text colour for (#2974), as the pages'
 * classes, those its own components drew and its own stylesheet name them.
 */
const textsOnIn = ({ candidates, ownCandidates = [], keptVariables = [] }: SiteCssOptions) =>
  textOnNamesIn([...candidates, ...ownCandidates, ...keptVariables]);

/**
 * The Tailwind entry stylesheet: theme, base styles and utilities, daisyUI with the site's theme,
 * and the fonts its theme uses. No `@import "tailwindcss"`: each layer is loaded from the resources.
 * With `tailwind: "package"`, the same stylesheet as a developer rebuilds it with Tailwind's CLI
 * from the `tailwindcss` package (developer files, X6): the site's classes listed in it, and those
 * of the exported pages read again, for classes a developer adds there. Not with components of the
 * site's own on them (C5): Tailwind reads a page's words as classes too, whatever their place, so
 * one the site's stylesheet refused (`ownCandidates`) would come back from the text it's written in.
 * `textsOn` is for a preview, which declares those colours after it ({@link StyleCompiler}).
 */
export function siteStylesheetSource(
  options: SiteCssOptions,
  tailwind: "bundled" | "package" = "bundled",
  textsOn: readonly string[] = textsOnIn(options),
): string {
  return [
    ...(tailwind === "bundled"
      ? [
          "@layer theme, base, components, utilities;",
          '@import "tailwindcss/theme.css" layer(theme);',
          '@import "tailwindcss/preflight.css" layer(base);',
          '@import "tailwindcss/utilities.css" layer(utilities);',
        ]
      : [
          '@import "tailwindcss" source(none);',
          ...(options.ownCandidates === undefined ? ['@source "../**/*.html";'] : []),
          // Tailwind reads classes from HTML without decoding its entities, so a class the page
          // escapes (`[&amp;:focus-within&gt;ul]:block`) would be missed there: each is listed as it
          // is. Brace expansion has no escape, so a class with a brace is left to the pages.
          ...[...new Set([...options.candidates, ...(options.ownCandidates ?? [])])]
            .filter((name) => !/[{}]/.test(name))
            .map(
              (name) =>
                `@source inline("${name.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}");`,
            ),
        ]),
    // An element waiting for its entrance animation (2.12, `entranceClasses` in site-components):
    // once webforge.js has marked the page, until it has moved in.
    "@custom-variant wf-waiting (:root[data-wf-animate] &:not([data-wf-shown]));",
    // ...and while it moves in, which its delay applies to, not to later changes.
    "@custom-variant wf-entering (&[data-wf-shown]:not([data-wf-done]));",
    themeCss(options.theme, {
      ...(options.evenSections === undefined ? {} : { evenSections: options.evenSections }),
      ...(options.turningCards === undefined ? {} : { turningCards: options.turningCards }),
      ...(options.pictureRows === undefined ? {} : { pictureRows: options.pictureRows }),
      ...(options.shownCards === undefined ? {} : { shownCards: options.shownCards }),
      ...(options.emptyTexts === undefined ? {} : { emptyTexts: options.emptyTexts }),
      textsOn,
    }),
    keptVariablesRule(options.keptVariables ?? []),
    // The accent font's files only when something is set in it (3.22, C8).
    fontFaces(
      fontFacesFor(options.theme, options.fonts, {
        accent: usesAccentFont([...options.candidates, ...(options.ownCandidates ?? [])]),
      }),
      options.fontsUrl,
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");
}

/** The classes the stylesheet `source` is compiled for: the site's, and its components' `gate` allows. */
async function candidatesOf(
  { candidates, ownCandidates = [] }: SiteCssOptions,
  source: string,
  gate: OwnClassGate,
): Promise<string[]> {
  const known = new Set(candidates);
  const own = ownCandidates.filter((name) => !known.has(name));
  return [...candidates, ...(await gate.allowed(source, own))];
}

/** `options` with only the classes of the site's own components that its stylesheet has. */
export async function withAllowedOwn(
  resources: StyleResources,
  options: SiteCssOptions,
): Promise<SiteCssOptions> {
  if (options.ownCandidates === undefined) return options;
  const gate = createOwnClassGate(tailwindLoaders(resources));
  const own = await gate.allowed(siteStylesheetSource(options), options.ownCandidates);
  return { ...options, ownCandidates: own };
}

/**
 * Compiles the site's CSS with Tailwind v4 and daisyUI, from the classes the pages actually use.
 * The output stays readable (X4): no minification.
 */
export async function buildSiteCss(
  resources: StyleResources,
  options: SiteCssOptions,
): Promise<string> {
  const source = siteStylesheetSource(options);
  const loaders = tailwindLoaders(resources);
  const candidates = await candidatesOf(options, source, createOwnClassGate(loaders));
  return (await compile(source, loaders)).build(candidates);
}

/**
 * Compiles the site's CSS like {@link buildSiteCss}, keeping its Tailwind compiler between builds
 * (3.1): preparing one takes about 100 ms, building from it a few.
 */
export type StyleCompiler = {
  /**
   * The CSS for `options`. A Tailwind compiler only ever adds the classes it is given to its CSS,
   * so with `grow` (a preview, 3.2) a class no page uses any more stays in until the theme's shape
   * changes. A preview is also compiled for the theme's shape (`themeShape`), its colours and
   * scales following as custom properties (`themeValuesCss`): a change of colour or size needs no
   * new compile, so it reaches the browser in milliseconds. Without `grow` (an export), the CSS is
   * always exactly {@link buildSiteCss}'s: the kept compiler is used only when none of the classes
   * it has seen are gone.
   */
  css(options: SiteCssOptions, grow?: boolean): Promise<string>;
};

/**
 * A Tailwind compiler kept between builds: its source, the compiler (still being prepared, until
 * it is), and the classes it has been given.
 */
type KeptCompiler = {
  readonly source: string;
  readonly compiler: Promise<Awaited<ReturnType<typeof compile>>>;
  readonly seen: Set<string>;
};

/**
 * A {@link StyleCompiler} over `resources`, which must stay the same for its lifetime. It keeps one
 * compiler for previews (`grow`) and one for exports: their sources never match, so with one
 * between them a preview and an export would each prepare a new compiler after the other (#671).
 *
 * A compiler is kept from the moment it starts being prepared, so a build asked for meanwhile uses
 * it too (#945): the canvas asks for its shown page's classes, then for the whole site's, before
 * the first compiler is ready. Builds from one compiler run in the order they were asked for, so an
 * exact build never gets a class asked for after it. A compiler that fails to prepare isn't kept.
 */
export function createStyleCompiler(resources: StyleResources): StyleCompiler {
  const kept: { grow?: KeptCompiler; exact?: KeptCompiler } = {};
  // One each, as the two never have the same source either.
  const gates = {
    grow: createOwnClassGate(tailwindLoaders(resources)),
    exact: createOwnClassGate(tailwindLoaders(resources)),
  };
  return {
    async css(options, grow = false) {
      // A preview's source has no text colour of a Background's, so a new one keeps the compiler.
      const source = grow
        ? siteStylesheetSource({ ...options, theme: themeShape(options.theme) }, "bundled", [])
        : siteStylesheetSource(options);
      const slot = grow ? "grow" : "exact";
      const candidates = await candidatesOf(options, source, gates[slot]);
      const wanted = new Set(candidates);
      const last = kept[slot];
      // Checked and kept in one go, with no await between: another build can't change it meanwhile.
      const reusable =
        last !== undefined &&
        last.source === source &&
        (grow || [...last.seen].every((name) => wanted.has(name)));
      const current: KeptCompiler =
        reusable && last !== undefined
          ? last
          : {
              source,
              compiler: compile(source, tailwindLoaders(resources)),
              seen: new Set<string>(),
            };
      kept[slot] = current;
      for (const name of wanted) current.seen.add(name);
      let compiler: Awaited<KeptCompiler["compiler"]>;
      try {
        // Each build waiting on one compiler resumes in the order it was asked for.
        compiler = await current.compiler;
      } catch (error) {
        if (kept[slot] === current) delete kept[slot];
        throw error;
      }
      const css = compiler.build(candidates);
      return grow
        ? `${css}
${themeValuesCss(options.theme, textsOnIn(options))}
`
        : css;
    },
  };
}

/**
 * How Tailwind gets the stylesheets and plugins the site's stylesheet names: from `resources`,
 * never from disk or the network. Shared with the class catalogue (class-catalogue.ts).
 */
export function tailwindLoaders(resources: StyleResources) {
  return {
    base: "/",
    loadStylesheet: async (id: string, base: string) => {
      const content = resources.stylesheets[id];
      if (content === undefined) {
        throw new Error(`Unknown stylesheet "${id}"`);
      }
      return { path: id, base, content };
    },
    loadModule: async (id: string, base: string) => {
      // daisyUI, and its custom-theme plugin for the site's own theme (2.1).
      const module =
        id === "daisyui"
          ? resources.daisyui
          : id === "daisyui/theme"
            ? resources.daisyuiTheme
            : null;
      if (module === null) {
        throw new Error(`Unknown Tailwind plugin "${id}"`);
      }
      return { path: id, base, module: module as never };
    },
  };
}

/** The classes used in `html`: every word of every `class` attribute, without duplicates. */
export function classCandidates(html: string): string[] {
  const candidates = new Set<string>();
  for (const match of html.matchAll(/\sclass="([^"]*)"/g)) {
    for (const name of (match[1] ?? "").split(/\s+/)) {
      if (name !== "") {
        // React escapes `&`, `<`, `>` and quotes in attributes; Tailwind needs the raw class name
        // (`[&:focus-within>ul]:block`).
        candidates.add(unescapeHtml(name));
      }
    }
  }
  return [...candidates].sort();
}
