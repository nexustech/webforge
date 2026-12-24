import { isMessageKey, t } from "@webforge/i18n";
import { type ColorRole, type TextStyle, themeTokensSchema } from "@webforge/model";
import {
  type FontRole,
  pairingAboutKey,
  pairingNameKey,
  THEME_SETTINGS,
  type ThemeSetting,
  themeAboutKey,
  themeNameKey,
} from "@webforge/themes";

/**
 * What an AI is told of the theme in words: the built-in themes and font pairings, in the string
 * catalogue's words, which people choose them by too (#2109), and what each setting does (#2113).
 * A setting's words are here, in English, as every tool's are: a person reads the setting's name on
 * its row and sees what it does. What there is to describe is `THEME_SETTINGS`' (#2111).
 */

const worded = (key: string, fallback: string) => (isMessageKey(key) ? t(key) : fallback);

/** Built-in theme `preset`'s name, and what it's like and who it suits. */
export const presetWords = (preset: string) => ({
  name: worded(themeNameKey(preset), preset),
  about: worded(themeAboutKey(preset), ""),
});

/** Font pairing `id`'s name, and what it's like and who it suits. */
export const pairingWords = (id: string) => ({
  name: worded(pairingNameKey(id), id),
  about: worded(pairingAboutKey(id), ""),
});

/** What each colour is for. */
const COLOUR_WORDS: Readonly<Record<ColorRole, string>> = {
  primary: "Brand: the one strong colour, on main buttons and links",
  secondary: "Accent: a second colour, for touches beside Brand",
  accent: "Second accent: a third colour, for small touches",
  neutral:
    "a dark or plain colour for quiet blocks; reversed sections' ground where inverse is unset",
  info: "notes and information",
  success: "what went well",
  warning: "warnings",
  error: "problems, such as a form's",
  "base-100": "Surface: the page's background",
  "base-200": "the second surface: every other section, flat cards",
  "base-300": "the third surface: lines and the deepest blocks",
  "base-content": "Text: the text on the surfaces",
  "primary-content": "text on primary",
  "secondary-content": "text on secondary",
  "accent-content": "text on accent",
  "neutral-content": "text on neutral",
  "info-content": "text on info",
  "success-content": "text on success",
  "warning-content": "text on warning",
  "error-content": "text on error",
};

/** What each font is for. */
const FONT_WORDS: Readonly<Record<FontRole, string>> = {
  heading: "headings",
  body: "all other text",
  accent: "only text whose own font is set to accent; it's usually the headings' font",
};

/** What each text style is for. */
const STYLE_WORDS: Readonly<Record<TextStyle, string>> = {
  h1: "a page's main heading",
  h2: "a section's heading",
  h3: "a heading within a section",
  h4: "a smaller heading",
  h5: "a small heading",
  h6: "the smallest heading",
  body: "body text",
  small: "small print and captions",
};

/** What each part of a text style is. */
const PART_WORDS: Readonly<
  Record<Extract<ThemeSetting, { readonly kind: "textStep" }>["part"], string>
> = {
  size: "how big, smallest first",
  weight: "how bold, lightest first",
  leading: "the space between its lines",
};

/** What each token does to the pages, by its setting's id. A test holds every token to one. */
const TOKEN_WORDS: Readonly<Record<string, string>> = {
  animations:
    "sections move in as visitors scroll: fading in (subtle) or sliding up (lively). The site's own choice: a switch of theme keeps it",
  "headings.case": "headings as written, in capitals, or in small capitals",
  "headings.tracking": "the space between headings' letters",
  "buttons.shape":
    "buttons' corners: square, as radius.field has them (rounded), or fully round (pill)",
  "buttons.size": "how big buttons are",
  "buttons.style":
    "a button filled with its colour, outlined in it, or text alone (ghost), unless it sets its own",
  "links.underline": "links in text underlined always, or only when pointed at",
  "radius.box": "the corners of boxes and cards",
  "radius.field": "the corners of form fields, and of buttons whose shape is rounded",
  "radius.selector": "the corners of checkboxes and badges",
  "images.corners": "photos' corners: square, as boxes are (rounded), or softer still",
  "cards.style":
    "cards flat on the second surface, outlined with a border, or raised with a shadow",
  "sections.rhythm":
    "a page's sections all on its surface, or every other one on the second surface",
  spacing: "how much room there is around and between things, on every page",
  shadow: "how strong shadows are",
  border: "how wide borders are",
  "effects.depth": "a slight 3D look on buttons and fields",
  "effects.noise": "a fine grain on coloured surfaces",
};

/** A colour's shape, as `setThemeTokens` takes one. */
const COLOUR_SHAPE = "{ l, c, h }, OKLCH: l 0 (black) to 1 (white), c 0 (grey) to 0.5, h 0 to 360";

/** What a setting is, and what it takes: values to choose among, or a shape in words. */
type Told = {
  readonly about: string;
  readonly values?: readonly (string | number | boolean)[];
  readonly takes?: string;
};

/**
 * Every setting of the theme for an AI (#2113), by its path in the tokens: what it does and what
 * it takes. A family is described once, with what each of its members is for: a colour is the same
 * on the page (`colors`) and in reversed sections (`inverse`), and each text style has the same
 * three parts. The pairings and themes are `themeChoices`' to list.
 */
export function themeSettings() {
  const colours: Record<string, string> = {};
  const fonts: Record<string, string> = {};
  const styles: Record<string, string> = {};
  const parts: Record<string, Told> = {};
  const settings: Record<string, Told> = {};
  for (const setting of THEME_SETTINGS) {
    switch (setting.kind) {
      case "colour":
        colours[setting.role] = COLOUR_WORDS[setting.role];
        break;
      case "font":
        fonts[setting.role] = FONT_WORDS[setting.role];
        break;
      case "textStep":
        styles[setting.style] = STYLE_WORDS[setting.style];
        parts[setting.part] = { about: PART_WORDS[setting.part], values: setting.values };
        break;
      case "ownColours":
        settings[setting.id] = {
          about:
            "the person's own colours, which elements name as own-<id>: the site's, kept in a switch of theme",
          takes: "the whole list, each { id, name, color }, never without one the site uses",
        };
        break;
      case "theme":
        settings[setting.id] = {
          about: "the name of the theme it is, or began as: only switchTheme changes it",
        };
        break;
      case "choice":
      case "toggle":
        settings[setting.id] = {
          about: TOKEN_WORDS[setting.id] ?? setting.id,
          values: setting.kind === "toggle" ? [false, true] : setting.values,
        };
        break;
      // Neither has a token of its own: a pairing sets the fonts (themeChoices), a scale the sizes.
      case "pairing":
      case "textScale":
        break;
      default:
        setting satisfies never;
    }
  }
  // Two the app shows no setting for (`LEFT_OUT`), as they come with a theme, but an AI may set.
  settings["scheme"] = {
    about:
      "how the browser draws scrollbars and form controls: dark when base-100 is dark. A switch of theme sets it",
    values: themeTokensSchema.shape.scheme.options,
  };
  settings["looks"] = {
    about:
      "the look every element of a kind starts from, such as every Button; an element's own look wins",
    takes:
      "{ <type>: { <field>: value } }, the look fields and values components gives for the type",
  };
  return {
    settings,
    "colors.<role>, inverse.<role>": {
      about:
        "the page's colours, and those of sections set to Reversed; without inverse, those are made from neutral",
      takes: COLOUR_SHAPE,
      roles: colours,
    },
    "fonts.<role>": {
      about: "a font: themeChoices' pairings give tested ones, with the tokens that set them",
      takes: '{ family, fallback }, fallback being "serif", "sans-serif" or "monospace"',
      roles: fonts,
    },
    "typeScale.<style>.<part>": {
      about: "how each kind of text is set",
      styles,
      parts,
    },
  };
}
