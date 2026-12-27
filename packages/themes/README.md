# @webforge/themes

A site's theme (2.1) as CSS, its colours and contrast checks, and the starter presets. The tokens themselves (`ThemeTokens`) and colour refs live in `@webforge/model`.

## Public API

- **`themeCss(tokens)`:** the theme as Tailwind and daisyUI source. The pipeline puts it after Tailwind's imports in the site's stylesheet. It contains:
  - daisyUI with none of its built-in themes, plus the site's own theme (every colour role, corners, border, depth and noise), named after the preset and the page's default;
  - a second theme, `inverseThemeName(tokens)` (`<preset>-inverse`), for sections that invert the page: the theme's `inverse` colours, or `inverseColors`' fallback (`neutral` as the surface, `neutral-content` as the text);
  - an `@theme` block: `font-sans` (body), `font-heading`, the spacing unit, the type scale as `text-h1` … `text-small`;
  - shades 50–950 of the colour roles (`primary-300`). Each theme sets them as `--wf-color-<role>-<step>` and the utilities read them where they're used, so they follow inverse sections. They're fixed values, not relative colours, which Safari 16.4–17 can't compute;
  - `--wf-*` variables for links, buttons and the shadow.
- **Colours:**
  - `contrastRatio(foreground, background, opacity?)`: WCAG 2, with a see-through foreground laid over the background first;
  - `shadeOf(color, step)`;
  - `hexToOklch(hex)`: a colour field's own `#rrggbb` colour, for contrast and swatches;
  - `resolveColorRef(tokens, ref, as, palette?)`: what a colour style field's value shows, for swatches and contrast. `as` says what it's drawn as: a `mark` (text, an icon, a border) or a `ground` (a background, a gradient's end). One of the person's own colours differs in reversed sections: a mark is fitted to their three surfaces at 3:1, a ground is as chosen (#2946);
  - `inverseColors(tokens)`.
- **`contrastIssues(tokens)`:** the pairs below AA in the page's colours and the inverse sections'. Text needs `AA_TEXT` (4.5), and so does Brand on every surface; Accent and Second accent there need `AA_LARGE` (3).
- **`oklchCss(color)`:** a colour as daisyUI writes it.
- **`THEME_PRESETS`** and **`themePreset(name)`:** light (a new site's), dark and high-contrast-rounded.
- **`switchedTheme(site, next, isColorField)`:** what the site's theme becomes when another is taken, whoever takes it: `next`, with the site's own colours and its site-wide settings (Animations) kept (#2788, #2109). `sameLook(a, b)` says whether two themes look the same.
- **`themeNameKey`, `themeAboutKey`, `pairingNameKey`, `pairingAboutKey`:** the message keys of a built-in theme's or pairing's name and of what it's like and who it suits (#2109).
- **Fonts (2.2):**
  - `FONT_CATALOGUE`: the ~50 families the installer bundles, from `src/fonts/catalogue.json`, which `pnpm font-catalogue` writes from Fontsource. Each has its CSS family, category (`FONT_CATEGORIES`), fallback, licence (OFL-1.1, Apache-2.0 or UFL-1.0 only, checked when it loads), npm package and version, and the files bundled (Latin and Latin Extended) with their unicode ranges, sizes and SHA-256;
  - `fontFacesFor(theme, families?)`: the font files a site with that theme uses, which its stylesheet declares and its export copies. These are the heading font's weights (upright) and the body font's weights, bold and italics; a static font's nearest weight stands in for a missing one. `families` are the fonts there are files for (the catalogue's by default; the app adds the downloaded ones). A family among none of them has no files;
  - `FONT_PAIRINGS`: the 15 tested pairings, a heading and a body font each; their names are `t("fonts.pairing.<id>")`;
  - `pairedFonts(fonts, pairing)` and `withHeading(fonts, heading)`: a theme's fonts with a pairing or another heading font, the accent following the headings unless it was chosen on its own (#2109);
  - `catalogueFont(id)` and `FONT_BUDGET_BYTES` (15 MB, which a test holds the bundled fonts to);
  - `catalogueFontSchema`: a family as the catalogue lists it, and as the app keeps a downloaded one;
  - **`@webforge/themes/font-plan`** (what the app uses of it is also re-exported from the main entry): the rules both the catalogue build and the app's downloads follow. `planFamily(metadata, choice, version, weightAxis?)` picks a family's files (Latin and Latin Extended; a variable font's weight axis, or 300–700 upright and 400/700 italic) and refuses a licence other than `FONT_LICENCES`, a font without Latin and a category outside `FONT_CATEGORIES`. It also has Fontsource's pinned API and jsDelivr's URLs (`FONTSOURCE_API`, `PACKAGE_FILES`, `PACKAGE_LISTINGS`) and the metadata schemas. It imports zod only, so `tools/src/build-font-catalogue.ts` runs it under plain Node.

Every value written into CSS comes from a token the model's schema checked, so nothing a site contains reaches the stylesheet as written.

## Boundaries

- Framework-free; depends on `@webforge/model` and zod only (its tests also read `@webforge/i18n`, to check every pairing and category has a name).
