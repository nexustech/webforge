/**
 * The keys of a built-in theme's and a tested font pairing's words (#2109), by its id: the name, and
 * the short phrase on its mood and who it suits. Keys only: the words are the string catalogue's,
 * the same ones for people (the theme lists, the Theme tab, the help) and for an AI, each reading
 * them from its own catalogue.
 */

/** The key of built-in theme `preset`'s name: "Bistro". */
export const themeNameKey = (preset: string) => `theme.preset.${preset}`;

/** The key of what built-in theme `preset` is like and who it suits: "Warm and earthy, for…". */
export const themeAboutKey = (preset: string) => `theme.preset.${preset}.about`;

/** The key of font pairing `id`'s name: "Classic". */
export const pairingNameKey = (id: string) => `fonts.pairing.${id}`;

/** The key of what font pairing `id` is like and who it suits. */
export const pairingAboutKey = (id: string) => `fonts.pairing.${id}.about`;
