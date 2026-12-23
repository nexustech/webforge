import { isMessageKey, t } from "@webforge/i18n";
import { pairingAboutKey, pairingNameKey, themeAboutKey, themeNameKey } from "@webforge/themes";

/**
 * The words of the built-in themes and the font pairings (#2109), wherever the window shows them:
 * the theme lists, the Theme tab and Theme Studio.
 */

/** The message of `key`, made from an id, if the catalogue has it. */
const worded = (key: string): string | undefined => (isMessageKey(key) ? t(key) : undefined);

/** A built-in theme's name; its own id for one the catalogue hasn't named yet. */
export const presetName = (preset: string): string => worded(themeNameKey(preset)) ?? preset;

/** What a built-in theme is like and who it suits; none for one this app doesn't list. */
export const presetAbout = (preset: string): string | undefined => worded(themeAboutKey(preset));

/** A font pairing's name; its own id for one the catalogue hasn't named yet. */
export const pairingName = (id: string): string => worded(pairingNameKey(id)) ?? id;

/** What a font pairing is like and who it suits. */
export const pairingAbout = (id: string): string | undefined => worded(pairingAboutKey(id));
