import { type FileIdentity, removeUnfinished } from "@webforge/storage";
import type { ProjectFailureReason, ProjectResult } from "../../shared/ipc-contract.js";
import type { WriterOutcomeOf } from "../../shared/storage-writer-protocol.js";
import { log, logFailure } from "../log.js";
import type { StorageWriter } from "../storage-writer.js";
import { defaultTimers, type Timers } from "../timers.js";
import { siteBuilt } from "./site-built.js";

// Opening a site's ZIP (4.7), or a version of the open site (4.6), as a new site (#2751, ADR 0029's
// addendum). Reading one, and building the new site's file from it, takes a thread of its own for
// each opening, so main's thread waits on neither, however large the site or slow the disk. What
// was read stays in the thread; it goes with it. A site that won't open has its backups checked in
// one too (#3164), before any is offered.

/**
 * How long an opening waits for its thread to end: one stuck on the disk ends when that does. A
 * version's opening then lets saves go on, since the close gives the last one 5 s in all. Less
 * than quitting gives a feature to close (2 s, `app-lifecycle.ts`), so `closing` can still remove
 * what the thread left.
 */
const STOP_WAIT_MS = 1_500;

/** Why a site's ZIP can't be opened, as the open dialog's failure says it. */
const SITE_ZIP_FAILURES = {
  "not-a-site-zip": "not-a-project",
  damaged: "corrupt",
  "newer-format": "newer-format",
  "older-format": "older-format",
  "too-large": "too-large",
} as const satisfies Record<
  Extract<WriterOutcomeOf<"read-site-zip">, { status: "refused" }>["reason"],
  ProjectFailureReason
>;

/**
 * Builds the new site's file at `path`, named `name`, from what was read, and answers which file it
 * is (#3162); throws if it can't.
 */
export type BuildReadSite = (path: string, name: string) => Promise<FileIdentity>;

/** Nothing read: why, or `canceled` when it was stopped, as Webforge quits, say. */
type NotRead = Extract<ProjectResult, { status: "failed" | "canceled" }>;

/** What came of reading a version: what builds the new site from it, or why not. */
export type VersionRead = { readonly status: "read"; readonly build: BuildReadSite } | NotRead;

/**
 * Whether this version can read a backup: `newer` when only a newer version can; `unknown` when the
 * check failed, or was stopped.
 */
export type BackupState = "readable" | "unreadable" | "newer" | "unknown";

/** What one opening reads, and builds from, in its own thread. */
export type SiteReader = {
  /** Reads and checks the site's ZIP at `path`; `name` is the site's. */
  readZip(
    path: string,
  ): Promise<
    { readonly status: "read"; readonly name: string; readonly build: BuildReadSite } | NotRead
  >;
  /**
   * Reads version `id` of the open site. `holding` runs the read with the site's path, holding the
   * store gate alone: the thread locks the file for reading, and a save that met the lock would
   * hold main's thread. A read that's stopped ends once the thread has let the file go, or after
   * {@link STOP_WAIT_MS}: a thread can't be stopped inside one statement of SQLite's, so one that
   * the disk holds longer still has the file then, and the save that comes next waits for it on
   * main, up to SQLite's own limit. The thread's statements are short for that reason: it leaves
   * out the check of the whole file.
   */
  readVersion(
    id: string,
    holding: (read: (sitePath: string) => Promise<VersionRead>) => Promise<VersionRead>,
  ): Promise<VersionRead>;
  /**
   * Checks that this version can read the backup at `path` (#3164). It's never the open site's
   * file, so it holds no store gate, and no save waits behind it.
   */
  checkSite(path: string): Promise<BackupState>;
  /** Whether the opening's thread has been stopped for good, as Webforge quits, say. */
  stopped(): boolean;
};

/** One opening's thread, and what it's doing. */
type Opening = {
  readonly thread: Pick<StorageWriter, "ask" | "stop">;
  /** Reading a version, or waiting to, so holding back any save that comes after. */
  readingVersion: boolean;
  /** The site whose file it was asked to build, which quitting removes if it's unfinished. */
  building: string | undefined;
  /** Settled once the thread has ended, or has had its time to. */
  stopped: Promise<void> | undefined;
};

/** What `read`, the thread's answer, means for the version's opening. */
function versionRead(
  read: WriterOutcomeOf<"read-version">,
  buildFrom: (token: number) => BuildReadSite,
): VersionRead {
  switch (read.status) {
    case "read":
      return { status: "read", build: buildFrom(read.token) };
    case "not-found":
      return { status: "failed", reason: "not-found" };
    case "unreadable":
    case "failed":
      log.error("Webforge could not read a version of a site", { code: read.code });
      return { status: "failed", reason: read.status === "unreadable" ? "corrupt" : "unknown" };
  }
}

/** Removes what a build of the site at `path` left unfinished, its thread ended. Never throws. */
function removeUnfinishedOf(path: string): void {
  try {
    removeUnfinished(path);
  } catch (error) {
    // The next site made there removes it.
    logFailure("Webforge could not remove a new site it stopped making", error);
  }
}

/** The threads that read sites to open as new ones: see {@link createSiteReaders}. */
export type SiteReaders = ReturnType<typeof createSiteReaders>;

/** Makes the threads `start` gives, one for each opening. */
export function createSiteReaders(
  start: () => Pick<StorageWriter, "ask" | "stop">,
  timers: Timers = defaultTimers,
) {
  const openings = new Set<Opening>();

  /** Ends the opening's thread, whatever it's doing, for good. */
  const stop = (opening: Opening): Promise<void> => {
    opening.stopped ??= new Promise((resolve) => {
      const timer = timers.setTimeout(resolve, STOP_WAIT_MS);
      opening.thread
        .stop()
        .catch((error: unknown) => logFailure("Webforge could not stop reading a site", error))
        .finally(() => {
          timers.clearTimeout(timer);
          resolve();
        });
    });
    return opening.stopped;
  };

  const readerOf = (opening: Opening): SiteReader => {
    const { thread } = opening;
    /** Builds from what the thread read as `token`; the thread has nothing more to do after it. */
    const buildFrom =
      (token: number): BuildReadSite =>
      async (path, name) => {
        // Asked, a stopped thread would start again, with nothing read.
        if (opening.stopped !== undefined) throw new Error("The site's reading was stopped");
        opening.building = path;
        let failed = false;
        try {
          return siteBuilt(
            await thread.ask("build-read-site", { read: token, sitePath: path, name }),
            "The new site couldn't be built from what was read",
          );
        } catch (error) {
          failed = true;
          throw error;
        } finally {
          // What was read, up to 2 GiB, goes now, not once the person has answered a question.
          const stopped = stop(opening);
          if (failed) {
            // A build that fails deletes its own file; a thread that ended part-way couldn't.
            await stopped;
            removeUnfinishedOf(path);
          }
        }
      };
    return {
      stopped: () => opening.stopped !== undefined,
      async readZip(path) {
        if (opening.stopped !== undefined) return { status: "canceled" };
        const read = await thread.ask("read-site-zip", { path });
        if (opening.stopped !== undefined) return { status: "canceled" };
        switch (read.status) {
          case "read":
            return { status: "read", name: read.name, build: buildFrom(read.token) };
          case "refused":
            return { status: "failed", reason: SITE_ZIP_FAILURES[read.reason] };
          case "not-found":
            return { status: "failed", reason: "not-found" };
          case "failed":
            log.error("Webforge could not read a site's ZIP", { code: read.code });
            return { status: "failed", reason: "unknown" };
        }
      },
      async readVersion(version, holding) {
        opening.readingVersion = true;
        try {
          return await holding(async (sitePath) => {
            // Stopped while it waited for the gate: asked, the thread would start again.
            if (opening.stopped !== undefined) return { status: "canceled" };
            const read = await thread.ask("read-version", { sitePath, version });
            if (opening.stopped !== undefined) {
              await opening.stopped;
              return { status: "canceled" };
            }
            return versionRead(read, buildFrom);
          });
        } finally {
          opening.readingVersion = false;
        }
      },
      async checkSite(path) {
        // Asked, a stopped thread would start again.
        if (opening.stopped !== undefined) return "unknown";
        const checked = await thread.ask("check-site", { path });
        if (checked.status === "readable") return "readable";
        if (opening.stopped === undefined) {
          log.error("Webforge could not read a backup of a site", { code: checked.code });
        }
        return checked.status === "failed" ? "unknown" : checked.status;
      },
    };
  };

  return {
    /** Runs `work` with a thread of its own to read a site in, stopped once it's over. */
    async withReader<T>(work: (reader: SiteReader) => Promise<T>): Promise<T> {
      const opening: Opening = {
        thread: start(),
        readingVersion: false,
        building: undefined,
        stopped: undefined,
      };
      openings.add(opening);
      try {
        return await work(readerOf(opening));
      } finally {
        openings.delete(opening);
        void stop(opening);
      }
    },
    /**
     * Stops any version being read, whose opening is then cancelled: before the open site's last
     * changes are saved as it closes or gives way to another, since that save would wait behind the
     * read, and could run out of time and be lost.
     */
    stopReadingVersions(): void {
      for (const opening of openings) if (opening.readingVersion) void stop(opening);
    },
    /** As Webforge quits: every thread stopped, and the unfinished file of a build removed. */
    async closing(): Promise<void> {
      await Promise.all(
        [...openings].map(async (opening) => {
          const { building } = opening;
          await stop(opening);
          if (building !== undefined) removeUnfinishedOf(building);
        }),
      );
    },
  };
}
