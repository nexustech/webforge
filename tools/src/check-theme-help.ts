// The Themes help page's part of help-check (#2113): docs/help/themes.md keeps up with the one
// description of the theme (`THEME_SETTINGS`, `@webforge/themes`), so a new setting, theme or font
// pairing can't arrive without its line in the help. It dictates no order: only that each is there,
// in its section, in the words the app shows.

import { t } from "@webforge/i18n/components";
import {
  FONT_PAIRINGS,
  pairingAboutKey,
  pairingNameKey,
  settingLabelKey,
  THEME_PRESETS,
  THEME_SETTINGS,
  type ThemeSetting,
  themeAboutKey,
  themeNameKey,
} from "@webforge/themes";
import { sectionText } from "./public-exports.js";

/** The page the theme is explained on. */
export const THEME_PAGE = "themes.md";

/**
 * The page's sections a setting may be named in. One the Theme tab shows as it opens (`essential`)
 * is explained with the tab; the rest may be there or with Theme Studio. A
 * label elsewhere, or in bold for something else there, doesn't count.
 */
const TAB_SECTIONS = ["Choosing a theme", "Changing the theme"] as const;
const STUDIO_SECTION = "Theme Studio";

/** A message by a key made at run time: `@webforge/i18n/components` holds every one. */
const say = (key: string) => t(key as Parameters<typeof t>[0]);

/** How many times `label` is in bold in `text`, with or without a colon: `**Shadows:**`. */
const timesBold = (text: string, label: string) =>
  [...text.matchAll(/\*\*([^*\n]+?):?\*\*/g)].filter((match) => match[1] === label).length;

/**
 * What the Themes page's text, `page`, leaves out: a setting's label, a theme or a font pairing;
 * none when it has them all. A label that names settings of different kinds, as Accent is both a
 * colour and a font, is needed once for each: not once for each group, as Brand is a colour of the
 * page's and of reversed sections'.
 */
export function checkThemeHelp(
  page: string,
  settings: readonly ThemeSetting[] = THEME_SETTINGS,
): readonly string[] {
  const problems: string[] = [];
  const sections = [...TAB_SECTIONS, STUDIO_SECTION].map((title) => ({
    title,
    text: sectionText(page, title),
  }));
  const gone = sections.filter(({ text }) => text === undefined);
  // Without a section, everything named in it would be reported as missing.
  if (gone.length > 0) {
    return gone.map(
      ({ title }) =>
        `${THEME_PAGE}: there's no section "${title}", where the theme's settings are named: put it back, or rename it in tools/src/check-theme-help.ts too (#2113)`,
    );
  }
  const textOf = (titles: readonly string[]) =>
    sections.flatMap(({ title, text }) => (titles.includes(title) ? [text] : [])).join("\n");
  const tab = textOf(TAB_SECTIONS);
  const anywhere = textOf([...TAB_SECTIONS, STUDIO_SECTION]);

  /** Each label's settings, one for each kind that has it: the essential one first. */
  const labels = new Map<string, Map<string, ThemeSetting>>();
  for (const setting of settings) {
    const label = say(settingLabelKey(setting));
    const kinds = labels.get(label) ?? new Map<string, ThemeSetting>();
    const same = kinds.get(setting.kind);
    if (same === undefined || (setting.essential && !same.essential)) {
      kinds.set(setting.kind, setting);
    }
    labels.set(label, kinds);
  }
  for (const [label, kinds] of labels) {
    const each = [...kinds.values()];
    const essential = each.filter((setting) => setting.essential).length;
    const short =
      timesBold(tab, label) < essential
        ? { need: essential, where: TAB_SECTIONS.map((title) => `"${title}"`).join(" or ") }
        : timesBold(anywhere, label) < each.length
          ? { need: each.length, where: `its section on the Theme tab or "${STUDIO_SECTION}"` }
          : undefined;
    if (short === undefined) continue;
    const times = short.need === 1 ? "" : ` ${short.need} times, once for each kind`;
    problems.push(
      `${THEME_PAGE}: the theme setting **${label}** (${each.map(({ id }) => id).join(", ")}) isn't named in bold${times} in ${short.where} (#2113)`,
    );
  }

  const lines = page.split("\n");
  for (const { what, name, about } of [
    ...THEME_PRESETS.map(({ preset }) => ({
      what: "theme",
      name: say(themeNameKey(preset)),
      about: say(themeAboutKey(preset)),
    })),
    ...FONT_PAIRINGS.map(({ id }) => ({
      what: "font pairing",
      name: say(pairingNameKey(id)),
      about: say(pairingAboutKey(id)),
    })),
  ]) {
    if (!lines.some((line) => timesBold(line, name) > 0 && line.includes(about))) {
      problems.push(
        `${THEME_PAGE}: the ${what} **${name}** isn't there with its words, "${about}", as the app shows them (#2109)`,
      );
    }
  }
  return problems;
}
