import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join, parse } from "node:path";
import { logFailure } from "../../log.js";

/**
 * The folder one run of Copilot's runtime has to itself (6.37c, ADR 0030), under the app's data,
 * and the environment it's started with: its home, user, cache and temporary folders are all in it,
 * so nothing of the person's own Copilot, Git or GitHub settings is read or written.
 *
 * The runtime writes who is signed in there: their GitHub account's name, their plan and the
 * organisations they belong to (`copilot/copilot-user-cache.json`, in `cache`). No token, and no
 * conversation: the session's files are kept in memory (`memory-files.ts`). So the folder goes as
 * the runtime stops, before Webforge ends; one a crash left goes at Webforge's next start, whether
 * or not Copilot is used again, and at once with a sign-out or a turn-off (`copilot-holder.ts`).
 */

/** Where the runs' folders are, in the app's data. */
const RUNS = "copilot-runs";

/** How a folder is removed: tried again, as Windows holds a program's files a moment after it ends. */
const REMOVAL = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

/** A run's folder, and the ones in it. */
export type RunFolder = {
  readonly path: string;
  /** The runtime's own settings folder. */
  readonly home: string;
  /** Stands in for the person's own folder. */
  readonly user: string;
  readonly cache: string;
  readonly temp: string;
  /** The folder it works in: always empty. */
  readonly work: string;
};

/** Makes a new run's folder in `userData`. */
export async function makeRunFolder(userData: string): Promise<RunFolder> {
  const path = join(userData, RUNS, randomUUID());
  const folder: RunFolder = {
    path,
    home: join(path, "home"),
    user: join(path, "user"),
    cache: join(path, "cache"),
    temp: join(path, "temp"),
    work: join(path, "work"),
  };
  await Promise.all(Object.values(folder).map((each) => mkdir(each, { recursive: true })));
  return folder;
}

/** Removes `path`, or leaves it for the next sweep: Windows may still hold it. Never rejects. */
export async function removeRunFolder(path: string): Promise<void> {
  try {
    await rm(path, REMOVAL);
  } catch (error) {
    logFailure("Webforge could not remove a folder of Copilot's", error);
  }
}

/**
 * Removes every run's folder in `userData`: those a crash left, or Windows still held. Only while
 * nothing runs and none may start, and Webforge runs once at a time, so none is in use. Never
 * rejects.
 */
export async function sweepRunFolders(userData: string): Promise<void> {
  const runs = join(userData, RUNS);
  // None yet, for whoever has never used Copilot.
  const left = await readdir(runs).catch(() => []);
  await Promise.all(left.map((name) => removeRunFolder(join(runs, name))));
}

/** What the runtime is given of the computer's own environment: the system's, and its proxy. */
const FROM_SYSTEM = [
  "SystemRoot",
  "SystemDrive",
  "windir",
  "ComSpec",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
] as const;

/**
 * What Windows' `spawn` adds of the person's own to any environment without them: their name, and
 * the computer's. So each is given, and says nothing.
 */
function windowsNames({ user }: RunFolder): Record<string, string> {
  const { root } = parse(user);
  return {
    HOMEDRIVE: root.replace(/\\$/, ""),
    HOMEPATH: user.slice(root.length - 1),
    USERNAME: "webforge",
    USERDOMAIN: "webforge",
    LOGONSERVER: "webforge",
  };
}

/**
 * The runtime's whole environment: this list and no more, so a `GITHUB_TOKEN` or a Copilot setting
 * of the person's own is never read. `from` is Webforge's own environment.
 */
export function runtimeEnvironment(
  folder: RunFolder,
  from: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const system = Object.fromEntries(
    FROM_SYSTEM.flatMap((name) => {
      const value = from[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
  return {
    ...system,
    ...(process.platform === "win32" ? windowsNames(folder) : {}),
    PATH: process.platform === "win32" ? join(from.SystemRoot ?? "", "System32") : "/usr/bin:/bin",
    HOME: folder.user,
    USERPROFILE: folder.user,
    APPDATA: folder.user,
    LOCALAPPDATA: folder.cache,
    XDG_CONFIG_HOME: folder.user,
    XDG_DATA_HOME: folder.user,
    XDG_STATE_HOME: folder.user,
    XDG_CACHE_HOME: folder.cache,
    TEMP: folder.temp,
    TMP: folder.temp,
    TMPDIR: folder.temp,
    // Exactly this word turns off its error reports, which a session's own setting leaves on.
    COPILOT_TELEMETRY_DISABLED: "true",
  };
}
