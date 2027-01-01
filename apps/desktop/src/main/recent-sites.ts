import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { recentSiteIdSchema } from "../shared/ipc/project.js";
import { createPerMinute } from "../shared/per-minute.js";
import type { AppFeature } from "./app-feature.js";
import { createJsonStore } from "./json-store.js";
import { logFailure } from "./log.js";
import { siteFileId } from "./site/site-paths.js";

/** How many sites the start screen lists, besides those pinned, which stay however many there are. */
const MAX_SITES = 12;

const entrySchema = z.strictObject({
  /** A hash of the path: the renderer refers to a site by it and never sees or sends paths. */
  id: recentSiteIdSchema,
  path: z.string().min(1),
  name: z.string().min(1),
  lastOpened: z.iso.datetime(),
  lastEdited: z.iso.datetime().nullable(),
  /** Kept at the top of the start screen (2.14b, LF-10). A list from before pinning reads as none. */
  pinned: z.boolean().default(false),
});

const fileSchema = z.strictObject({ version: z.literal(1), sites: z.array(entrySchema) });

type Entry = z.infer<typeof entrySchema>;

const EMPTY: z.infer<typeof fileSchema> = { version: 1, sites: [] };

/** A site on the start screen's Recent list. */
export type RecentSite = {
  readonly id: string;
  readonly name: string;
  /** The file's name, e.g. `Rosa's Bakery.wforge`; the full path stays in the main process. */
  readonly fileName: string;
  /** The name of the folder the file is in, e.g. `Documents` (2.14b). */
  readonly folder: string;
  readonly lastOpened: string;
  readonly lastEdited: string | null;
  /** A JPEG data URL of the canvas when the site was last closed, if there is one. */
  readonly thumbnail: string | null;
  /** The file is no longer where it was (moved, deleted, on a disconnected drive). */
  readonly missing: boolean;
  /** Kept at the top of the list (2.14b). */
  readonly pinned: boolean;
  /** The site open in the window now: File › Open Recent shows it, but can't open it again (3.18). */
  readonly open: boolean;
};

/**
 * `sites`, most recently opened first, without the oldest unpinned ones past `max`: pinned sites
 * stay, however many there are.
 */
function capped(sites: readonly Entry[], max: number): Entry[] {
  let unpinned = 0;
  return sites.filter((site) => site.pinned || unpinned++ < max);
}

/** A site file's id in the Recent list: its {@link siteFileId}, the id its backups use too. */
export const recentSiteId = (path: string): string => siteFileId(path);

/**
 * The start screen's Recent list (F-SITE-2): `userData/recent.json` plus thumbnails in
 * `userData/recent-thumbnails/<id>.jpg`. It lives only on this computer, next to the user's
 * preferences; nothing of it is logged. A damaged or unknown file just means an empty list.
 * Read and written one change at a time through {@link createJsonStore}.
 */
export function createRecentSites(options: {
  readonly dir: string;
  readonly now?: () => Date;
  readonly max?: number;
}) {
  const now = options.now ?? (() => new Date());
  const max = options.max ?? MAX_SITES;
  const file = join(options.dir, "recent.json");
  const thumbnails = join(options.dir, "recent-thumbnails");
  const thumbnailPath = (id: string) => join(thumbnails, `${id}.jpg`);
  /** Each site's edit time written in the last minute, so most saves don't even read the file. */
  const editWritten = createPerMinute(1, () => now().getTime());
  /** The open site's name as it was last given, unless it couldn't be written (#3147): for the same. */
  let given: { readonly id: string; readonly name: string } | undefined;

  // A damaged or unknown file is written over: the list is rebuilt as sites are opened.
  const store = createJsonStore(file, fileSchema, { empty: EMPTY, onDamaged: "reset" });

  /** The listed sites; none when the file can't be read now, which is no reason to fail. */
  const read = (): Promise<Entry[]> =>
    store.read().then(
      (stored) => stored.sites,
      () => [],
    );

  /** Writes what `edit` makes of the list, if anything, then drops unlisted sites' thumbnails. */
  const change = async (edit: (sites: readonly Entry[]) => Entry[] | undefined) => {
    let written: Entry[] | undefined;
    await store.update((stored) => {
      written = edit(stored.sites);
      return written === undefined ? undefined : { version: 1, sites: written };
    });
    if (written !== undefined && existsSync(thumbnails)) {
      const kept = new Set(written.map((site) => `${site.id}.jpg`));
      for (const name of readdirSync(thumbnails).filter((entry) => !kept.has(entry))) {
        rmSync(join(thumbnails, name), { force: true });
      }
    }
  };

  const update = (path: string, next: (entry: Entry | undefined) => Entry | undefined) => {
    const id = recentSiteId(path);
    return change((sites) => {
      const entry = next(sites.find((site) => site.id === id));
      return entry === undefined
        ? undefined
        : capped([entry, ...sites.filter((site) => site.id !== id)], max);
    });
  };

  return {
    /** Puts a site at the top of the list as just opened (or created). */
    opened(path: string, name: string): Promise<void> {
      given = undefined;
      return update(path, (existing) => ({
        id: recentSiteId(path),
        path: resolve(path),
        name,
        lastOpened: now().toISOString(),
        lastEdited: existing?.lastEdited ?? null,
        pinned: existing?.pinned ?? false,
      }));
    },

    /**
     * Records that the open site was saved, its name now `name`: the time at most once a minute per
     * site, a new name at once (#3147). One taken off the list while it's open isn't put back.
     */
    async edited(path: string, name: string): Promise<void> {
      const time = now();
      const id = recentSiteId(path);
      if (editWritten.full(id) && given?.id === id && given.name === name) return;
      // As it's asked for, not once it's written: a rename undone while its write waits is given too.
      const asked = { id, name };
      given = asked;
      const written = update(path, (existing) => {
        if (existing === undefined) return undefined;
        const last = existing.lastEdited === null ? 0 : Date.parse(existing.lastEdited);
        if (time.getTime() - last < 60_000) {
          return existing.name === name ? undefined : { ...existing, name };
        }
        // Counted from the time written, not when the file was read.
        editWritten.count(id, time.getTime());
        return { ...existing, name, lastEdited: time.toISOString() };
      });
      try {
        await written;
      } catch (error) {
        // Tried again at the next save, unless a later one has given its own.
        if (given === asked) given = undefined;
        throw error;
      }
    },

    /** Stores the canvas thumbnail of a listed site. */
    async saveThumbnail(path: string, jpeg: Uint8Array): Promise<void> {
      const id = recentSiteId(path);
      if (!(await read()).some((site) => site.id === id)) return;
      mkdirSync(thumbnails, { recursive: true });
      writeFileSync(thumbnailPath(id), jpeg);
    },

    /**
     * The list: pinned sites first, then the rest, each most recently opened first. `openPath` is
     * the site open in the window, if one is.
     */
    async list(openPath?: string): Promise<RecentSite[]> {
      const sites = await read();
      const openId = openPath === undefined ? undefined : recentSiteId(openPath);
      const ordered = [
        ...sites.filter((site) => site.pinned),
        ...sites.filter((site) => !site.pinned),
      ];
      return ordered.map((site) => {
        const thumbnail = thumbnailPath(site.id);
        return {
          id: site.id,
          name: site.name,
          fileName: basename(site.path),
          folder: basename(dirname(site.path)),
          lastOpened: site.lastOpened,
          lastEdited: site.lastEdited,
          thumbnail: existsSync(thumbnail)
            ? `data:image/jpeg;base64,${readFileSync(thumbnail).toString("base64")}`
            : null,
          missing: !existsSync(site.path),
          pinned: site.pinned,
          open: site.id === openId,
        };
      });
    },

    /** The path of a listed site, for opening it; `undefined` for an unknown id. */
    async pathOf(id: string): Promise<string | undefined> {
      return (await read()).find((site) => site.id === id)?.path;
    },

    /** Pins a listed site to the top of the list, or unpins it (2.14b). */
    setPinned(id: string, pinned: boolean): Promise<void> {
      return change((sites) =>
        sites.some((site) => site.id === id && site.pinned !== pinned)
          ? sites.map((site) => (site.id === id ? { ...site, pinned } : site))
          : undefined,
      );
    },

    /** Takes a site off the list (its file is untouched). */
    remove(id: string): Promise<void> {
      return change((sites) =>
        sites.some((site) => site.id === id) ? sites.filter((site) => site.id !== id) : undefined,
      );
    },

    /** Takes every site off the list but the pinned ones: File › Open Recent › Clear Recent (3.18). */
    clearUnpinned(): Promise<void> {
      return change((sites) =>
        sites.some((site) => !site.pinned) ? sites.filter((site) => site.pinned) : undefined,
      );
    },

    /** Resolves once every change asked so far is written: before the app exits. */
    idle: () => store.idle(),
  };
}

/** See {@link createRecentSites}. */
export type RecentSites = ReturnType<typeof createRecentSites>;

/** The Recent list is a convenience: a write that fails is logged by its code, nothing more. */
const recentFailed = (error: unknown) =>
  logFailure("Webforge could not update the Recent list", error);

/**
 * The Recent list as a feature (A12): a site goes to its top as it opens, is marked edited as it is
 * saved, under its new name when that save renamed it, and its last write finishes before Webforge
 * exits.
 */
export function recentSitesFeature(
  recent: Pick<RecentSites, "opened" | "edited" | "idle">,
  /** The open site, as the project session has it. */
  session: {
    current(): { readonly name: string } | null;
    currentPath(): string | undefined;
  },
): AppFeature {
  return {
    site: {
      opened: (_access, path) => {
        const name = session.current()?.name;
        if (name !== undefined) void recent.opened(path, name).catch(recentFailed);
      },
      committed: () => {
        const path = session.currentPath();
        const name = session.current()?.name;
        if (path === undefined || name === undefined) return;
        void recent.edited(path, name).catch(recentFailed);
      },
    },
    quit: () => recent.idle(),
  };
}
