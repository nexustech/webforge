// Which heavy runs are going on this machine, and in which worktree (#1759): the check CLAUDE.md
// asks for before starting one (_One heavy run at a time on a shared machine_).
//
// Usage (the root "machine-busy" script):
//   pnpm machine-busy      lists each heavy run and its worktree; exits 1 while one runs, 0 when none,
//                          and 2 when it can't list the processes or every one of the lock's ports
//                          is something else's (one that is gets a warning line)
//   pnpm machine-busy --claim -- <command…>
//                          claims the machine as a heavy script does (waiting its turn), runs the
//                          command, and exits with its code: for a heavy command that isn't a script
//
// The heavy scripts claim the machine themselves (`tools/src/heavy-run.ts`, #2131): the lock's
// ports name its holder, which this asks first. The machine is busy while the lock is held or the
// process list shows a heavy run, so a run started outside the scripts (`npx playwright test`), or
// a container that outlived its run, still counts.
//
// The heavy runs are `pnpm check`, `check:quick`, `e2e`, `e2e:packaged`, `e2e:perf`, `bench`,
// `visual`, `visual:docker` and `template-thumbnails`, however they were started: through pnpm, or
// as the command a script runs (`playwright test`, `vitest bench`, `node tools/src/…`). A run
// started by another (`pnpm check` starting `pnpm test`) counts once, as the outermost.
// `visual:docker` is also found by its container, whose tests no host process runs: one with a
// bind to /src, whose source is the worktree.
//
// A run's worktree comes from its working directory where the system shows it (Linux and macOS),
// otherwise from an absolute path in its own or its descendants' command lines (Windows can't
// read another process's working directory). Only the worktree's folder name is printed. Command
// lines are read only to name the run and its folder: nothing else of them is printed or kept.
//
// This file has no relative imports so Node can run it directly with type stripping: it shares
// code through `@webforge/tools/lib/…` (tools/README.md).

import { existsSync, readlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  clock,
  type Holder,
  heavyRunPorts,
  holderOfAny,
  type PortsHolding,
  runClaimed,
  StrangerOnPortError,
  thisWorktree,
} from "@webforge/tools/lib/heavy-run-lock";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

/** A process as the system lists it. */
export type Process = {
  readonly pid: number;
  readonly ppid: number;
  readonly command: string;
  readonly started: Date | undefined;
};

/** What a heavy run is called: the pnpm script that starts it. */
export type RunName =
  | "check"
  | "check:quick"
  | "test"
  | "test:compiled"
  | "e2e"
  | "e2e:packaged"
  | "e2e:perf"
  | "bench"
  | "visual"
  | "visual:docker"
  | "template-thumbnails";

/** A heavy run: what it is, the worktree it runs in (its root folder) and when it started. */
export type HeavyRun = {
  readonly run: RunName;
  readonly worktree: string | undefined;
  readonly started: Date | undefined;
};

/** Is this folder a checkout of the repository (the main one or a worktree)? */
export type IsCheckout = (folder: string) => boolean;

/** The scripts that claim the machine (`tools/src/heavy-run.ts`), each running `<name>:run`. */
export const CLAIMING_SCRIPTS = [
  "check",
  "check:quick",
  "e2e",
  "e2e:packaged",
  "e2e:perf",
  "bench",
  "visual",
  "visual:docker",
  "template-thumbnails",
] as const satisfies readonly RunName[];

/**
 * The pnpm scripts that are heavy runs, by name (as `pnpm <script>` or `pnpm run <script>`): each
 * claiming script, its `<name>:run` (the run itself, which the claiming one starts, and CI runs),
 * and the scripts those start.
 */
const HEAVY_SCRIPTS: Readonly<Record<string, RunName>> = {
  ...Object.fromEntries(
    CLAIMING_SCRIPTS.flatMap((name) => [
      [name, name],
      [`${name}:run`, name],
    ]),
  ),
  test: "test",
  "test:compiled": "test:compiled",
  "e2e:visual": "visual",
};

/** pnpm options that take the next argument as their value. */
const PNPM_VALUE_OPTIONS = new Set(["--filter", "-F", "--dir", "-C", "--workspace-dir"]);

/**
 * The command line as words, slashes made forward. A quoted string is one word, so a shell's
 * `-c "…"` script is never read as the commands it names: a loop that waits for the machine
 * before a `pnpm check:quick` isn't one. The processes the script starts are found on their own.
 */
function words(command: string): string[] {
  return [...command.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g)].map((match) =>
    (match[1] ?? match[2] ?? match[3] ?? "").replaceAll("\\", "/"),
  );
}

/** The word's file name, without a Windows launcher's extension. */
function program(word: string): string {
  return (word.split("/").at(-1) ?? word).toLowerCase().replace(/\.(exe|cmd|ps1|cjs|mjs|js)$/, "");
}

/** The value of `--config`/`-c` (either `--config x` or `--config=x`), or "". */
function configOf(args: readonly string[]): string {
  for (const [index, arg] of args.entries()) {
    if (arg === "--config" || arg === "-c") return args[index + 1] ?? "";
    if (arg.startsWith("--config=")) return arg.slice("--config=".length);
  }
  return "";
}

/** The run a `pnpm …` command starts, from the words after `pnpm`. */
function pnpmRun(args: readonly string[]): RunName | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (PNPM_VALUE_OPTIONS.has(arg)) {
      index++;
    } else if (!arg.startsWith("-")) {
      if (arg === "run" || arg === "run-script") return pnpmRun(args.slice(index + 1));
      if (arg === "exec" || arg === "dlx") return commandRun(args.slice(index + 1));
      return HEAVY_SCRIPTS[arg];
    }
  }
  return undefined;
}

/** The run that a command line, as words, is: a launcher and its arguments. */
function commandRun(all: readonly string[]): RunName | undefined {
  for (const [index, word] of all.entries()) {
    const name = program(word);
    const args = all.slice(index + 1);
    if (word.endsWith("tools/src/check-quick.ts")) return "check:quick";
    if (word.endsWith("tools/src/visual-docker.ts")) {
      return args.includes("--project=template-thumbnails")
        ? "template-thumbnails"
        : "visual:docker";
    }
    if (name === "pnpm") return pnpmRun(args);
    // `playwright test`, through its shim or its CLI file (`…/@playwright/test/cli.js test`).
    if (
      (name === "playwright" || (name === "cli" && word.includes("playwright/"))) &&
      args[0] === "test"
    ) {
      const config = configOf(args);
      if (config.includes("packaged")) return "e2e:packaged";
      if (config.includes("perf")) return "e2e:perf";
      if (config.includes("visual")) return "visual";
      return "e2e";
    }
    if (name === "vitest") {
      if (args.includes("bench")) return "bench";
      if (configOf(args).includes("vitest.compiled.config")) return "test:compiled";
      if (args.some((arg) => arg.startsWith("--coverage"))) return "test";
      return undefined;
    }
    // `docker run … -v <worktree>:/src …`, as visual-docker.ts starts its container.
    if (name === "docker" && args[0] === "run") {
      return args.some((arg) => arg.endsWith(":/src")) ? "visual:docker" : undefined;
    }
  }
  return undefined;
}

/** The heavy run a process's command line starts, if it starts one. */
export function classify(command: string): RunName | undefined {
  return commandRun(words(command));
}

/** Is this `tools/src/heavy-run.ts`, which claims the machine before it starts a run? */
function isClaimer(command: string): boolean {
  return words(command).some((word) => word.endsWith("tools/src/heavy-run.ts"));
}

/** Absolute paths in a command line, slashes made forward, a `:/src` bind's target cut off. */
export function pathsIn(command: string): string[] {
  const quoted = [...command.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? "");
  const bare = command.replaceAll(/"[^"]*"/g, " ").split(/\s+/);
  return [...quoted, ...bare]
    .map((each) => each.replaceAll("\\", "/"))
    .flatMap((each) => each.split(/(?<=..):(?=\/)/))
    .filter((each) => /^([A-Za-z]:\/|\/[^/])/.test(each));
}

/**
 * The checkout a path is in: the longest of its leading folders that is one. A worktree under
 * the main checkout (`.claude/worktrees/<name>`) is found before the main checkout.
 */
export function checkoutOf(path: string, isCheckout: IsCheckout): string | undefined {
  const parts = path.replace(/\/+$/, "").split("/");
  for (let length = parts.length; length >= 2; length--) {
    const folder = parts.slice(0, length).join("/");
    if (isCheckout(folder)) return folder;
  }
  return undefined;
}

/**
 * What {@link heavyRuns} needs besides the process list. None of this script's own processes is
 * a heavy run, so it leaves none out: following its own ancestors through a reused pid could
 * lead into another worktree's run and hide it.
 */
export type Lookups = {
  readonly isCheckout: IsCheckout;
  /** A process's working directory, where the system shows it. */
  readonly cwdOf?: (pid: number) => string | undefined;
};

/** The heavy runs in a process list, each once, as the outermost process that starts it. */
export function heavyRuns(processes: readonly Process[], lookups: Lookups): HeavyRun[] {
  const byPid = new Map(processes.map((each) => [each.pid, each]));
  // A process keeps its parent's pid after the parent ends, and Windows gives that pid to newer
  // processes (Docker Desktop's tray, say, then names a `pnpm check` as its parent). A parent
  // started after its child isn't its parent.
  const parentOf = (child: Process): Process | undefined => {
    const parent = byPid.get(child.ppid);
    if (parent === undefined || parent === child) return undefined;
    const { started } = child;
    return started !== undefined && parent.started !== undefined && parent.started > started
      ? undefined
      : parent;
  };
  const children = new Map<number, Process[]>();
  for (const each of processes) {
    const parent = parentOf(each);
    if (parent !== undefined) children.set(parent.pid, [...(children.get(parent.pid) ?? []), each]);
  }
  const ancestors = (pid: number): number[] => {
    const found: number[] = [];
    const start = byPid.get(pid);
    // It stops if the chain loops, which a reused pid without a start time could make it do.
    for (
      let parent = start && parentOf(start);
      parent !== undefined && !found.includes(parent.pid);
      parent = parentOf(parent)
    ) {
      found.push(parent.pid);
    }
    return found;
  };
  const descendants = (pid: number): Process[] => {
    const found: Process[] = [];
    const queue = [...(children.get(pid) ?? [])];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      if (found.includes(next)) continue;
      found.push(next);
      queue.push(...(children.get(next.pid) ?? []));
    }
    return found;
  };

  const runs = new Map<number, RunName>();
  for (const each of processes) {
    const run = classify(each.command);
    if (run !== undefined) runs.set(each.pid, run);
  }
  // A claiming script's pnpm (`pnpm e2e`) only starts heavy-run.ts, which waits for the machine,
  // then starts the run (`pnpm run e2e:run`). It launches the run but isn't it: one that's still
  // waiting is no run, and a running one is dated from when its run began.
  for (const pid of [...runs.keys()]) {
    if (descendants(pid).some((each) => isClaimer(each.command))) runs.delete(pid);
  }

  const checkouts = new Map<string, string | undefined>();
  const checkout = (path: string) => {
    if (!checkouts.has(path)) checkouts.set(path, checkoutOf(path, lookups.isCheckout));
    return checkouts.get(path);
  };
  const worktreeOf = (root: Process): string | undefined => {
    const cwd = lookups.cwdOf?.(root.pid);
    const fromCwd = cwd === undefined ? undefined : checkout(cwd.replaceAll("\\", "/"));
    if (fromCwd !== undefined) return fromCwd;
    for (const each of [root, ...descendants(root.pid)]) {
      for (const path of pathsIn(each.command)) {
        const found = checkout(path);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  return processes.flatMap((each) => {
    const run = runs.get(each.pid);
    if (run === undefined || ancestors(each.pid).some((pid) => runs.has(pid))) return [];
    return [{ run, worktree: worktreeOf(each), started: each.started }];
  });
}

const container = z.object({
  State: z.object({ StartedAt: z.string().optional() }).optional(),
  HostConfig: z.object({ Binds: z.array(z.string()).nullable().optional() }).optional(),
});

/**
 * The `visual:docker` runs in `docker inspect`'s output: each container with a bind to /src,
 * whose source (as `-v` gave it) is the worktree.
 */
export function containerRuns(inspect: string, isCheckout: IsCheckout): HeavyRun[] {
  return z
    .array(container)
    .parse(JSON.parse(inspect))
    .flatMap((each) => {
      const bind = each.HostConfig?.Binds?.find((one) => /:\/src(:[a-z,]+)?$/.test(one));
      if (bind === undefined) return [];
      const source = bind
        .replace(/:\/src(:[a-z,]+)?$/, "")
        .replaceAll("\\", "/")
        // Docker Desktop sometimes gives a Windows folder as its own VM sees it (recorded).
        .replace(
          /^\/run\/desktop\/mnt\/host\/([a-z])\//,
          (_, drive: string) => `${drive.toUpperCase()}:/`,
        );
      const started = each.State?.StartedAt;
      return [
        {
          run: "visual:docker" as const,
          worktree: checkoutOf(source, isCheckout) ?? source,
          started: started === undefined ? undefined : new Date(started),
        },
      ];
    });
}

/**
 * Process runs and container runs together: a container started by a `visual:docker` (or
 * `template-thumbnails`) run that's listed already is that run, not another.
 */
export function mergeRuns(fromProcesses: readonly HeavyRun[], fromContainers: readonly HeavyRun[]) {
  const merged = [...fromProcesses];
  for (const box of fromContainers) {
    const index = merged.findIndex(
      (each) =>
        (each.run === "visual:docker" || each.run === "template-thumbnails") &&
        !fromContainers.includes(each) &&
        (each.worktree === undefined || each.worktree === box.worktree),
    );
    const launcher = merged[index];
    if (launcher === undefined) {
      merged.push(box);
    } else {
      merged[index] = { ...launcher, worktree: launcher.worktree ?? box.worktree };
    }
  }
  return merged;
}

/** Is the holder's run the scanned one: the same run, in the same worktree (or an unknown one)? */
function isHolders(run: HeavyRun, holder: Holder): boolean {
  return (
    run.run === holder.run &&
    (run.worktree === undefined ||
      basename(run.worktree).toLowerCase() === holder.worktree.toLowerCase())
  );
}

/** A listed run's line: its name, its worktree's folder, and what else is known of it. */
function line(run: string, where: string, notes: readonly string[]): string {
  return `  ${run} in ${where}${notes.length === 0 ? "" : ` (${notes.join(", ")})`}`;
}

/**
 * What to print, and the exit code: 1 while a heavy run is going (the lock's holder, or one the
 * scan found), 0 when none is. The holder's run, if the scan found it too, is listed once.
 */
export function report(
  runs: readonly HeavyRun[],
  here: string,
  holder?: Holder,
): { readonly text: string; readonly exitCode: 0 | 1 } {
  const scanned = [...runs];
  const lines: string[] = [];
  if (holder !== undefined) {
    const index = scanned.findIndex((each) => isHolders(each, holder));
    if (index >= 0) scanned.splice(index, 1);
    const isHere = holder.worktree.toLowerCase() === basename(here).toLowerCase();
    lines.push(
      line(holder.run, holder.worktree, [
        ...(isHere ? ["this worktree"] : []),
        `since ${clock(holder.started)}`,
        "claimed",
      ]),
    );
  }
  for (const each of scanned) {
    const where = each.worktree === undefined ? "an unknown worktree" : basename(each.worktree);
    lines.push(
      line(each.run, where, [
        ...(each.worktree?.toLowerCase() === here.toLowerCase() ? ["this worktree"] : []),
        ...(each.started === undefined ? [] : [`since ${clock(each.started)}`]),
      ]),
    );
  }
  if (lines.length === 0) {
    return { text: "No heavy run is going on this machine.", exitCode: 0 };
  }
  const count = lines.length === 1 ? "1 heavy run is" : `${lines.length} heavy runs are`;
  return {
    text: [
      `${count} going on this machine:`,
      ...lines,
      "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
    ].join("\n"),
    exitCode: 1,
  };
}

const cimProcess = z.object({
  ProcessId: z.number(),
  ParentProcessId: z.number(),
  CommandLine: z.string().nullable(),
  Started: z.string().nullable(),
});

/** The process list from `Get-CimInstance Win32_Process` as JSON ({@link WINDOWS_LIST}). */
export function parseWindowsProcesses(json: string): Process[] {
  // Windows PowerShell's ConvertTo-Json leaves some control characters in a command line as they
  // are, which JSON.parse refuses (seen on the shared machine). Outside a string there's only
  // whitespace, so a space in place of each keeps the JSON's meaning.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they're what it replaces.
  const text = json.replaceAll(/[\u0000-\u001f]/g, " ");
  const parsed = z.union([z.array(cimProcess), cimProcess]).parse(JSON.parse(text));
  return (Array.isArray(parsed) ? parsed : [parsed]).map((each) => ({
    pid: each.ProcessId,
    ppid: each.ParentProcessId,
    command: each.CommandLine ?? "",
    started: each.Started === null ? undefined : new Date(each.Started),
  }));
}

/** Seconds from `ps`'s elapsed time, `[[dd-]hh:]mm:ss`. */
export function elapsedSeconds(etime: string): number | undefined {
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(etime);
  if (match === null) return undefined;
  const [, days, hours, minutes, seconds] = match.map((part) => Number(part ?? 0));
  return (((days ?? 0) * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0);
}

/** The process list from `ps -A -ww -o pid=,ppid=,etime=,command=` ({@link POSIX_LIST}). */
export function parsePs(text: string, now: Date): Process[] {
  return text.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (match === null) return [];
    const elapsed = elapsedSeconds(match[3] ?? "");
    return [
      {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        command: match[4] ?? "",
        started: elapsed === undefined ? undefined : new Date(now.getTime() - elapsed * 1000),
      },
    ];
  });
}

/** Runs a command and gives its output, or undefined when it couldn't run or failed. */
export type Exec = (command: string, args: readonly string[]) => string | undefined;

/** PowerShell's process list, with each start time as an ISO date. */
export const WINDOWS_LIST =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine," +
  "@{n='Started';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress";

export const POSIX_LIST = ["-A", "-ww", "-o", "pid=,ppid=,etime=,command="] as const;

/** Every process on the machine. */
export function listProcesses(platform: NodeJS.Platform, exec: Exec, now: Date): Process[] {
  if (platform === "win32") {
    const json = exec("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      WINDOWS_LIST,
    ]);
    if (json === undefined) throw new Error("PowerShell couldn't list the processes.");
    return parseWindowsProcesses(json);
  }
  const text = exec("ps", POSIX_LIST);
  if (text === undefined) throw new Error("ps couldn't list the processes.");
  return parsePs(text, now);
}

/**
 * Every running container's `visual:docker` run. No Docker, or Docker not running, is no
 * container, not an error.
 */
export function listContainerRuns(exec: Exec, isCheckout: IsCheckout): HeavyRun[] {
  const ids = (exec("docker", ["ps", "-q"]) ?? "").split(/\s+/).filter(Boolean);
  if (ids.length === 0) return [];
  const inspect = exec("docker", ["inspect", ...ids]);
  return inspect === undefined ? [] : containerRuns(inspect, isCheckout);
}

/** A process's working directory: `/proc` on Linux, `lsof` on macOS; Windows doesn't show it. */
export function workingDirectory(
  platform: NodeJS.Platform,
  pid: number,
  exec: Exec,
  readLink: (path: string) => string,
): string | undefined {
  if (platform === "linux") {
    try {
      return readLink(`/proc/${pid}/cwd`);
    } catch {
      return undefined;
    }
  }
  if (platform === "darwin") {
    const out = exec("lsof", ["-a", "-d", "cwd", "-p", String(pid), "-Fn"]);
    return out
      ?.split("\n")
      .find((line) => line.startsWith("n"))
      ?.slice(1);
  }
  return undefined;
}

/** A checkout of this repository: the workspace file, and this repository's own tools. */
export function isRepositoryCheckout(folder: string): boolean {
  return (
    existsSync(join(folder, "pnpm-workspace.yaml")) &&
    existsSync(join(folder, "tools/src/visual-docker.ts"))
  );
}

/** What `--claim -- <command…>` asks for: the command, or why the call is wrong. */
export function claimedCommand(
  argv: readonly string[],
): { readonly command: string; readonly args: readonly string[] } | string | undefined {
  if (!argv.includes("--claim")) return undefined;
  const dashes = argv.indexOf("--");
  const [command, ...args] = dashes < 0 ? [] : argv.slice(dashes + 1);
  if (command === undefined || argv.indexOf("--claim") > dashes) {
    return "Usage: pnpm machine-busy --claim -- <command…>";
  }
  return { command, args };
}

/** What a claimed command is called in the lock's answer: its heavy run, or its program. */
export function claimedRunName(command: string, args: readonly string[]): string {
  const all = [command, ...args].map((arg) => arg.replaceAll("\\", "/"));
  return commandRun(all) ?? program(all[0] ?? command);
}

/**
 * What the lock's ports say, as the report needs it: the holder, or none, and a warning for each
 * port that's something else's. Throws {@link StrangerOnPortError} when every one is.
 */
export function holderIn(found: PortsHolding): {
  readonly holder: Holder | undefined;
  readonly warnings: readonly string[];
} {
  if (found.kind === "stranger") throw new StrangerOnPortError(found.strangers);
  return {
    holder: found.kind === "held" ? found.holder : undefined,
    warnings: found.strangers.map(
      ({ port, why }) =>
        `Warning: port ${port}, one of the heavy-run lock's, is taken by something else (${why}); ` +
        "the lock uses another.",
    ),
  };
}

if (import.meta.main) {
  const { spawnSync } = await import("node:child_process");
  const exec: Exec = (command, args) => {
    const result = spawnSync(command, args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return result.status === 0 ? result.stdout : undefined;
  };
  try {
    const claimed = claimedCommand(process.argv.slice(2));
    if (typeof claimed === "string") {
      console.error(claimed);
      process.exit(2);
    }
    if (claimed !== undefined) {
      process.exit(
        await runClaimed({
          run: claimedRunName(claimed.command, claimed.args),
          worktree: thisWorktree(),
          command: claimed.command,
          args: claimed.args,
          env: process.env,
          platform: process.platform,
          log: (text) => console.error(text),
        }),
      );
    }
    const { holder, warnings } = holderIn(await holderOfAny(heavyRunPorts(process.env)));
    for (const warning of warnings) console.error(warning);
    const now = new Date();
    const processes = listProcesses(process.platform, exec, now);
    const fromProcesses = heavyRuns(processes, {
      isCheckout: isRepositoryCheckout,
      cwdOf: (pid) => workingDirectory(process.platform, pid, exec, readlinkSync),
    });
    const runs = mergeRuns(fromProcesses, listContainerRuns(exec, isRepositoryCheckout));
    const here = resolve(import.meta.dirname, "../..").replaceAll("\\", "/");
    const { text, exitCode } = report(runs, here, holder);
    console.log(text);
    process.exit(exitCode);
  } catch (error) {
    console.error(messageOf(error));
    process.exit(2);
  }
}
