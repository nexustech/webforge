import { themeIdSchema, themeTokensSchema } from "@webforge/model";
import { z } from "zod";
import type { ApiOf } from "../ipc-api.js";

/** The most themes My themes keeps on a computer. */
export const MAX_OWN_THEMES = 200;

/** One of the person's own themes (2.23): a theme with its id and name in My themes. */
export const ownThemeSchema = themeTokensSchema.extend({
  own: themeTokensSchema.shape.own.unwrap(),
});

/** A theme of the person's own: the site's theme tokens, with `own` set. */
export type OwnTheme = z.infer<typeof ownThemeSchema>;

/** My themes, as main lists them. */
const ownThemesListedSchema = z.strictObject({
  /** The person's own themes on this computer, most recently kept first. */
  themes: z.array(ownThemeSchema).max(MAX_OWN_THEMES),
  /** Whether the file they're in can't be read (#3165): it's kept, and `themes` lists none of it. */
  damaged: z.boolean(),
});

/** See {@link ownThemesListedSchema}. */
export type OwnThemesListed = z.infer<typeof ownThemesListedSchema>;

/**
 * What keeping a theme did: kept it; kept it in a new list, as the one before is damaged
 * (`new-list`, #3165); or not, as My themes holds as many as it may (`full`), or as the window was
 * closing and the list is damaged, which nobody would have been told (`left`).
 */
const keepOutcomeSchema = z.enum(["kept", "new-list", "full", "left"]);

/** See {@link keepOutcomeSchema}. */
export type KeepOutcome = z.infer<typeof keepOutcomeSchema>;

/**
 * IPC channels of the `themes` domain (`themes:*`), keyed by `window.webforge.themes`' method names
 * (#1987). Each one's arguments are checked.
 */
export const themesChannels = {
  /** The person's own themes on this computer, or that the file they're in is damaged. */
  list: {
    channel: "themes:list",
    request: z.tuple([]),
    response: ownThemesListedSchema,
  },
  /**
   * Keeps one of the person's own themes, by its id: new, or in place of the one kept before; a new
   * one isn't kept once My themes holds {@link MAX_OWN_THEMES}. `closing`: sent as the window
   * closes, which never starts a new list in place of a damaged one (#3165).
   */
  keep: {
    channel: "themes:keep",
    request: z.tuple([ownThemeSchema, z.boolean()]),
    response: keepOutcomeSchema,
  },
  /** Removes one of the person's own themes from this computer; sites keep their copies. */
  remove: {
    channel: "themes:remove",
    request: z.tuple([themeIdSchema]),
    response: z.null(),
  },
} as const;

/**
 * `window.webforge.themes`: My themes (2.23, PH2-17), the person's own themes kept on this computer
 * so their other sites can use them. Not site content: each site keeps its own copy of its theme.
 * One method for each of {@link themesChannels} (#1987).
 */
export type ThemesApi = ApiOf<typeof themesChannels>;
