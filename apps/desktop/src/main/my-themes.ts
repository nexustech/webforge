import { join } from "node:path";
import { z } from "zod";
import {
  type KeepOutcome,
  MAX_OWN_THEMES,
  type OwnTheme,
  type OwnThemesListed,
  ownThemeSchema,
} from "../shared/ipc/themes.js";
import { createJsonStore, type JsonStoreFiles } from "./json-store.js";
import { log } from "./log.js";

/** The file's shape: its version, then the themes, most recently kept first. */
const fileSchema = z.strictObject({ version: z.literal(1), themes: z.array(z.unknown()) });

/**
 * `entry` with an accent font (3.22): one kept before there was one has its headings' font, as a
 * site's theme does when it opens in format 11, so it looks the same. Anything else as it is, for
 * the schema to check.
 */
function withAccent(entry: unknown): unknown {
  if (typeof entry !== "object" || entry === null) return entry;
  const fonts = (entry as { fonts?: unknown }).fonts;
  if (typeof fonts !== "object" || fonts === null || "accent" in fonts || !("heading" in fonts)) {
    return entry;
  }
  return { ...entry, fonts: { ...fonts, accent: fonts.heading } };
}

const idOf = (entry: unknown): string | undefined => {
  const own = (entry as { own?: { id?: unknown } } | null)?.own;
  return typeof own?.id === "string" ? own.id : undefined;
};

/**
 * My themes (2.23, PH2-17): the person's own themes, kept in `userData/themes.json` so every site
 * on this computer can use them. Not site content (each site keeps its own copy of its theme), and
 * nothing of it is logged. A theme this build can't read is skipped but kept as it is. A file it
 * can't read at all (damaged, or a newer build's) lists as none, `damaged` with it, and is moved
 * aside as `themes.damaged-<time>.json` before anything is written over it, so no theme is lost: by
 * the next theme kept, which says that it started a new list (#3165). One that's
 * there but can't be opened now (locked by antivirus, the indexer or a sync client) is an error,
 * never "no themes", so nothing is written over it. Reads and writes go through
 * {@link createJsonStore}: one at a time, in the order asked, renames tried again while the file is
 * briefly locked.
 */
export function createMyThemes(options: {
  readonly dir: string;
  readonly max?: number;
  readonly now?: () => Date;
  readonly files?: JsonStoreFiles;
}) {
  const max = options.max ?? MAX_OWN_THEMES;
  const store = createJsonStore(join(options.dir, "themes.json"), fileSchema, {
    empty: { version: 1, themes: [] },
    onDamaged: "move-aside",
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.files === undefined ? {} : { files: options.files }),
  });
  /**
   * The file was damaged, and no new list has been started since (#3165). Kept apart from the file:
   * one moved aside by a save that then failed isn't there to say so. Themes in it again, as from a
   * backup put back, say it's whole.
   */
  let lost = false;
  const found = (damaged: boolean, themes: readonly unknown[]) => {
    if (damaged && !lost) log.warn("Webforge found its list of the person's own themes damaged");
    lost = damaged || (lost && themes.length === 0);
  };
  return {
    /** The themes this build can read, most recently kept first; or that the file is damaged. */
    async list(): Promise<OwnThemesListed> {
      const { value, damaged } = await store.look();
      found(damaged, value.themes);
      const themes = value.themes.flatMap((entry) => {
        const theme = ownThemeSchema.safeParse(withAccent(entry));
        return theme.success ? [theme.data] : [];
      });
      return { themes, damaged: lost };
    },
    /**
     * Keeps `theme` first, in place of the one with its id if there is one. A new theme isn't kept
     * once My themes holds its most: "full". The first kept after the file was found damaged says
     * so, "new-list"; one sent as the window closes or loads again (`closing`) leaves that file be,
     * "left", as there would be no window to say it in (#3165).
     */
    async keep(theme: OwnTheme, closing = false): Promise<KeepOutcome> {
      let outcome = "kept" as KeepOutcome;
      await store.update(({ themes }, damaged) => {
        found(damaged, themes);
        if (lost && closing) {
          outcome = "left";
          return undefined;
        }
        const others = themes.filter((entry) => idOf(entry) !== theme.own.id);
        if (others.length === themes.length && themes.length >= max) {
          outcome = "full";
          return undefined;
        }
        if (lost) outcome = "new-list";
        return { version: 1, themes: [theme, ...others] };
      });
      // Only once it's written: a save that failed leaves it to the next one to say.
      if (outcome === "new-list") lost = false;
      return outcome;
    },
    /** Resolves once every read and write asked so far is done: before the app exits. */
    idle: () => store.idle(),
    /** Removes the theme with `id`, if it is kept. */
    remove(id: string): Promise<void> {
      return store.update(({ themes }) => {
        const kept = themes.filter((entry) => idOf(entry) !== id);
        return kept.length === themes.length ? undefined : { version: 1, themes: kept };
      });
    },
  };
}

/** See {@link createMyThemes}. */
export type MyThemes = ReturnType<typeof createMyThemes>;
