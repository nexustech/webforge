import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  edgeName,
  labelledText,
  MAIN_FILL,
  parseTextOn,
  SHADE_STEPS,
  SHADED_ROLES,
  type ThemeTokens,
  textOnVariable,
} from "@webforge/model";
import { type FontFace, fontFacesFor, THEME_PRESETS, themeCss } from "@webforge/themes";
import type { Plugin } from "vite";
import { OWN_COLOURS_THEME } from "../src/stories/own-colours-theme.js";
import { SEE_THROUGH_BACKGROUNDS, SEE_THROUGH_NAMES } from "../src/stories/see-through.js";

/** The themes a stylesheet is written for: every preset, and one with colours of the person's own. */
const THEMES: readonly ThemeTokens[] = [...THEME_PRESETS, OWN_COLOURS_THEME];

/** Where each theme's stylesheet and the fonts they use are written (ignored by git). */
const THEMES_DIR = join(import.meta.dirname, "themes");

/** The module the theme stories import: each theme's compiled CSS, by preset name. */
const MODULE = "virtual:webforge-theme-css";

/** The module the preview imports (2.16): a loader of each preset's compiled CSS, by name. */
const LAZY_MODULE = "virtual:webforge-theme-css/lazy";

/** The theme's colours a filled button can be on, or over a picture. */
const BUTTON_GROUNDS = [
  ...["primary", "secondary", "accent", "neutral"],
  ...["info", "success", "warning", "error", "base-100"],
];

/** A class's variants for each run of devices. */
const DEVICES = "max-md:,md:max-lg:,lg:,max-lg:,md:";

/** The font packages are the pipeline's dependencies, as the desktop app's bundled fonts are. */
const fromPipeline = createRequire(join(import.meta.dirname, "../../pipeline/package.json"));

/**
 * An `@font-face` for each of `faces`, as the pipeline writes them (`fontFaces` in its css.ts),
 * pointing at the copies beside the stylesheet.
 */
function fontFaces(faces: readonly FontFace[]): string {
  return faces
    .map(
      (face) => `@font-face {
  font-family: "${face.family}";
  font-style: ${face.style};
  font-weight: ${typeof face.weight === "number" ? face.weight : face.weight.join(" ")};
  font-display: swap;
  src: url("./fonts/${face.file}") format("woff2");
  unicode-range: ${face.unicodeRange.replaceAll(",", ", ")};
}`,
    )
    .join("\n");
}

/**
 * The classes of the person's own colours in `preset` (#2946), as text, a border, a background and
 * a gradient's ends, which no source file writes out; none for a theme without such colours.
 */
const ownColourSources = (preset: ThemeTokens): readonly string[] =>
  (preset.ownColors ?? []).map(
    ({ id }) => `@source inline("{text,border,bg,from,to}-own-${id}{,!}");`,
  );

/**
 * The Backgrounds stories have text on that `preset` has no text colour for (#2974), by the name of
 * the text's: every shade, the default gradient, another colour, and the person's own with a
 * gradient between the first two; and the see-through ones (#3017). An export has its pages' alone.
 */
function textsOn(preset: ThemeTokens): readonly string[] {
  const own = (preset.ownColors ?? []).map(({ id }) => `own-${id}`);
  return [
    ...SHADED_ROLES.flatMap((role) => SHADE_STEPS.map((step) => `${role}-${step}`)),
    "primary--secondary",
    "1f6feb",
    ...own,
    ...(own.length < 2 ? [] : [own.slice(0, 2).join("--")]),
  ]
    .map((ground) => `on-${ground}`)
    .concat(SEE_THROUGH_NAMES);
}

/** The names of a filled button's edge on each colour the stories have one on (#3015). */
function edgesOn(preset: ThemeTokens): readonly string[] {
  const grounds = [
    ...BUTTON_GROUNDS.map((on) => ({ on })),
    ...textsOn(preset).flatMap((name) => parseTextOn(name) ?? []),
  ];
  return grounds.flatMap((ground) =>
    [MAIN_FILL, { on: "primary" }, { on: "secondary" }].flatMap(
      (fill) => edgeName(fill, ground) ?? [],
    ),
  );
}

/** The classes that give a button the edge called `name`, on every device on the theme's own colours. */
const edgeSources = (name: string): string => {
  const devices = BUTTON_GROUNDS.some((ground) => name.endsWith(`--at--${ground}`)) ? DEVICES : "";
  return `@source inline("{${devices},wf-round-hovered:,hover:}[--wf-edge:var(${textOnVariable(name)})]");`;
};

/** The classes that draw a text in colour `name`, and an outlined button on that ground (#2979). */
const textOnSources = (name: string): readonly string[] => {
  const colour = textOnVariable(name);
  const label = labelledText(name) !== undefined;
  return [
    ...(label ? [] : [`{,hover:,wf-round-hovered:}text-(${colour}){!,}`]),
    `[--wf-${label ? "paper" : "ink"}:var(${colour})]`,
  ].map((classes) => `@source inline("${classes}");`);
};

/**
 * `preset`'s stylesheet as an export's would be (`siteStylesheetSource` in the pipeline): Tailwind,
 * the entrance-animation variants, the theme and its fonts, and the sources in sources.css, so
 * every class a component can use is there.
 */
function stylesheet(preset: ThemeTokens, sources: readonly string[]): string {
  return [
    '@import "tailwindcss";',
    "@custom-variant wf-waiting (:root[data-wf-animate] &:not([data-wf-shown]));",
    "@custom-variant wf-entering (&[data-wf-shown]:not([data-wf-done]));",
    themeCss(preset, { textsOn: [...textsOn(preset), ...edgesOn(preset)] }),
    ...sources,
    ...textsOn(preset).flatMap(textOnSources),
    ...edgesOn(preset).map(edgeSources),
    ...SEE_THROUGH_BACKGROUNDS.map((name) => `@source inline("${name}");`),
    ...ownColourSources(preset),
    fontFaces(fontFacesFor(preset)),
  ].join("\n");
}

/**
 * Writes a stylesheet for each of {@link THEMES} into `themes/`, with the font files it uses beside it: the
 * theme stories (2.13) show a whole page in each, in an iframe of its own, and every other story
 * is shown in the preset the toolbar chooses (2.16), as a theme's `@theme` settings (fonts,
 * spacing, type scale) apply to the whole page they're in.
 */
export function writeThemeStylesheets(): void {
  rmSync(THEMES_DIR, { recursive: true, force: true });
  mkdirSync(join(THEMES_DIR, "fonts"), { recursive: true });
  // sources.css's sources, one folder further from src.
  const sources = readFileSync(join(import.meta.dirname, "sources.css"), "utf8")
    .split("\n")
    .filter((line) => line.startsWith("@source"))
    .map((line) => line.replace('"../src', '"../../src'));
  for (const preset of THEMES) {
    for (const face of fontFacesFor(preset)) {
      copyFileSync(
        fromPipeline.resolve(`${face.package}/files/${face.file}`),
        join(THEMES_DIR, "fonts", face.file),
      );
    }
    writeFileSync(join(THEMES_DIR, `${preset.preset}.css`), stylesheet(preset, sources));
  }
}

/**
 * The modules of each preset's stylesheet, compiled by Tailwind's Vite plugin (`?inline`, so its
 * fonts become assets): `virtual:webforge-theme-css` has every one, for the theme stories, and
 * `virtual:webforge-theme-css/lazy` a loader for each, so a story loads only its own (2.16).
 */
export function themeGallery(): Plugin {
  const names = THEMES.map((preset) => preset.preset);
  const path = (name: string) =>
    JSON.stringify(`${join(THEMES_DIR, `${name}.css`).replaceAll("\\", "/")}?inline`);
  return {
    name: "webforge:theme-gallery",
    resolveId: (id) => (id === MODULE || id === LAZY_MODULE ? `\0${id}` : undefined),
    load(id) {
      if (id === `\0${MODULE}`) {
        return [
          ...names.map((name, at) => `import css${at} from ${path(name)};`),
          `export default { ${names.map((name, at) => `${JSON.stringify(name)}: css${at}`).join(", ")} };`,
        ].join("\n");
      }
      if (id === `\0${LAZY_MODULE}`) {
        const loaders = names.map(
          (name) => `${JSON.stringify(name)}: () => import(${path(name)}).then((m) => m.default)`,
        );
        return `export default { ${loaders.join(", ")} };`;
      }
      return undefined;
    },
  };
}
