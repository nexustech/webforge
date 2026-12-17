import { execFile, spawnSync } from "node:child_process";
import { existsSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

// The heavy runs going on this machine, as its process list and Docker show them (#1759, #2131).
// Imported as `@webforge/tools/lib/heavy-run-scan` by `machine-busy.ts`, which reports them, and
// by `heavy-run-lock.ts`, whose claim waits while the scan finds a run besides its own: one
// started outside the scripts (`npx playwright test`), a container that outlived its run, or a
// run whose claiming script was killed and left it going.
//
// The heavy runs are `pnpm check`, `check:quick`, `e2e`, `e2e:packaged`, `e2e:perf`, `bench`,
// `visual`, `visual:docker`, `template-thumbnails` and `try-scaffolds`, however they were started:
// through pnpm, or as the command a script runs (`playwright test`, `vitest bench`,
// `node tools/src/…`). A run
// started by another (`pnpm check` starting `pnpm test`) counts once, as the outermost.
// `visual:docker` is also found by its container, whose tests no host process runs: one with a
// bind to /src, whose source is the worktree.
//
// A run's worktree comes from its working directory where the system shows it (Linux and macOS),
// otherwise from an absolute path in its own or its descendants' command lines (Windows can't
// read another process's working directory). Command lines are read only to name the run and its
// folder: nothing else of them is kept.

/** A process as the system lists it. */
export type Process = {
  readonly pid: number;
  readonly ppid: number;
  readonly command: string;
  readonly started: Date | undefined;
  /**
   * Its record in the list couldn't be read whole (#2571): its command is the record's own text,
   * from its command line on, so a heavy run named there is still found.
   */
  readonly unreadable?: true;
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
  | "template-thumbnails"
  | "try-scaffolds";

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
  "try-scaffolds",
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
    if (word.endsWith("tools/src/try-scaffolds.ts")) return "try-scaffolds";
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

/** What a claimed command is called in the lock's answer: its heavy run, or its program. */
export function claimedRunName(command: string, args: readonly string[]): string {
  const all = [command, ...args].map((arg) => arg.replaceAll("\\", "/"));
  return commandRun(all) ?? program(all[0] ?? command);
}

/**
 * Does this command claim the machine before it starts a run: `tools/src/heavy-run.ts`, or
 * `tools/src/machine-busy.ts --claim -- <command…>`? One that waits is no run; the run is what it
 * starts once it holds the machine.
 */
export function isClaimer(command: string): boolean {
  const all = words(command);
  if (all.some((word) => word.endsWith("tools/src/heavy-run.ts"))) return true;
  const script = all.findIndex((word) => word.endsWith("tools/src/machine-busy.ts"));
  if (script < 0) return false;
  const args = all.slice(script + 1);
  const claim = args.indexOf("--claim");
  const dashes = args.indexOf("--");
  return claim >= 0 && (dashes < 0 || claim < dashes);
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

/** What {@link heavyRuns} needs besides the process list. */
export type Lookups = {
  readonly isCheckout: IsCheckout;
  /** A process's working directory, where the system shows it. */
  readonly cwdOf?: (pid: number) => string | undefined;
};

/** A process list's family tree: each process's parent, ancestors and descendants. */
function familyOf(processes: readonly Process[]) {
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
  return {
    byPid,
    ancestors: (pid: number): number[] => {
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
    },
    descendants: (pid: number): Process[] => {
      const found: Process[] = [];
      const queue = [...(children.get(pid) ?? [])];
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        if (found.includes(next)) continue;
        found.push(next);
        queue.push(...(children.get(next.pid) ?? []));
      }
      return found;
    },
  };
}

/** The heavy runs in a process list, each once, with its outermost process's pid. */
function runsWithPids(
  processes: readonly Process[],
  lookups: Lookups,
): { readonly pid: number; readonly run: HeavyRun }[] {
  const { ancestors, descendants } = familyOf(processes);

  const runs = new Map<number, RunName>();
  for (const each of processes) {
    // A claimer (`heavy-run.ts`, `machine-busy.ts --claim`) only waits for the machine, then
    // starts the run: it isn't one, though `machine-busy --claim -- playwright test` names one.
    if (isClaimer(each.command)) continue;
    const run = classify(each.command);
    if (run !== undefined) runs.set(each.pid, run);
  }
  // A claiming script's pnpm (`pnpm e2e`) only starts heavy-run.ts, which waits for the machine,
  // then starts the run (`pnpm run e2e:run`). It launches the run but isn't it: one that's still
  // waiting is no run, and a running one is dated from when its run began. Only a claimer's
  // nearest run is its launcher: a run whose tests start a claimer further down (`pnpm check`'s
  // tests of heavy-run.ts) is still a run.
  for (const claimer of processes.filter((each) => isClaimer(each.command))) {
    const launcher = ancestors(claimer.pid).find((pid) => runs.has(pid));
    if (launcher !== undefined) runs.delete(launcher);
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
    return [{ pid: each.pid, run: { run, worktree: worktreeOf(each), started: each.started } }];
  });
}

/** The heavy runs in a process list, each once, as the outermost process that starts it. */
export function heavyRuns(processes: readonly Process[], lookups: Lookups): HeavyRun[] {
  return runsWithPids(processes, lookups).map((each) => each.run);
}

/**
 * The processes that are `self` or one of its ancestors: a run among them is the caller's own (the
 * `pnpm e2e` whose claim is scanning, say), never one to wait for. A parent started after its
 * child isn't followed, so a pid the system gave again can't lead into another worktree's run.
 */
export function ownProcesses(processes: readonly Process[], self: number): ReadonlySet<number> {
  return new Set([self, ...familyOf(processes).ancestors(self)]);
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
 * `template-thumbnails`) run that's listed already is that run, not another. The process runs
 * keep their places at the start of the list.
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

const cimProcess = z.object({
  ProcessId: z.number(),
  ParentProcessId: z.number(),
  CommandLine: z.string().nullable(),
  Started: z.string().nullable(),
});

type CimProcess = z.infer<typeof cimProcess>;

/** A record of {@link WINDOWS_LIST}'s as a process. */
function processOf(record: CimProcess): Process {
  return {
    pid: record.ProcessId,
    ppid: record.ParentProcessId,
    command: record.CommandLine ?? "",
    started: record.Started === null ? undefined : new Date(record.Started),
  };
}

/**
 * How each of {@link WINDOWS_LIST}'s records starts: `Select-Object` puts its pid and its
 * parent's first. Global, for finding every record in a list.
 */
const RECORD_HEAD = /\{"ProcessId":(\d+),"ParentProcessId":(\d+)/g;

/** A record of the list, read whole or only as far as its head. */
type Piece = { readonly pid: number; readonly ppid: number; readonly text: string };

/**
 * The list's records, each from one head ({@link RECORD_HEAD}) to the next, to be read one at a
 * time. A broken record's command line can hold a head itself (its quotes left unescaped, as
 * #2568's were): the record is then cut in two there. That only ever makes more pieces, each kept:
 * every record starts a piece of its own, so none is lost or joined to another.
 */
function recordsIn(text: string): Piece[] {
  const heads = [...text.matchAll(RECORD_HEAD)];
  return heads.map((head, index) => ({
    pid: Number(head[1]),
    ppid: Number(head[2]),
    text: text
      .slice(head.index, heads[index + 1]?.index)
      .trim()
      .replace(/\s*[,\]]?\s*$/, ""),
  }));
}

/**
 * An unreadable record's command line, as near as can be told: from its start to the last
 * `","Started":`, or to the record's end, with its JSON escapes undone.
 */
function rawCommand(record: string): string {
  const field = '"CommandLine":"';
  const at = record.indexOf(field);
  const from = at === -1 ? record : record.slice(at + field.length);
  const end = from.lastIndexOf('","Started":');
  return (end === -1 ? from : from.slice(0, end)).replaceAll(/\\(["\\/])/g, "$1");
}

/** `JSON.parse`'s value, or undefined for text that isn't JSON. */
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What came back in place of a process list, for its error: its length and how it starts. */
function describeOutput(text: string): string {
  const cut = text.indexOf('"CommandLine"');
  const start = (cut === -1 ? text : text.slice(0, cut)).slice(0, 120).trim();
  return `${text.length} characters${start === "" ? "" : `, starting ${JSON.stringify(start)}`}`;
}

/**
 * The process list from `Get-CimInstance Win32_Process` as JSON ({@link WINDOWS_LIST}). A record
 * that doesn't parse doesn't spoil the rest (#2571): it is kept as {@link Process.unreadable}.
 * Throws when nothing in it can be read as a process.
 */
export function parseWindowsProcesses(json: string): Process[] {
  // Windows PowerShell's ConvertTo-Json leaves some control characters in a command line as they
  // are, which JSON.parse refuses (seen on the shared machine). Outside a string there's only
  // whitespace, so a space in place of each keeps the JSON's meaning.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they're what it replaces.
  const text = json.replaceAll(/[\u0000-\u001f]/g, " ");
  const whole = z.union([z.array(cimProcess), cimProcess]).safeParse(safeJson(text));
  if (whole.success) {
    return (Array.isArray(whole.data) ? whole.data : [whole.data]).map(processOf);
  }
  const processes: Process[] = [];
  // A piece after one that doesn't parse may be a piece of that one's command line rather than a
  // record of its own: it is read, but marked unreadable too.
  let afterBroken = false;
  for (const piece of recordsIn(text)) {
    const parsed = cimProcess.safeParse(safeJson(piece.text));
    if (!parsed.success) {
      const { pid, ppid } = piece;
      processes.push({
        pid,
        ppid,
        command: rawCommand(piece.text),
        started: undefined,
        unreadable: true,
      });
    } else {
      processes.push(
        afterBroken ? { ...processOf(parsed.data), unreadable: true } : processOf(parsed.data),
      );
    }
    afterBroken = !parsed.success;
  }
  if (processes.length === 0) {
    throw new Error(`PowerShell's process list couldn't be read: ${describeOutput(text)}.`);
  }
  return processes;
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
export type Exec = (command: string, args: readonly string[]) => Promise<string | undefined>;

/** {@link Exec}, waiting for the command: for a quick one, such as macOS's `lsof`. */
export type ExecSync = (command: string, args: readonly string[]) => string | undefined;

/** {@link Exec} on this machine, never through a shell. */
export const systemExec: Exec = (command, args) =>
  new Promise((done) => {
    execFile(
      command,
      args,
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout) => done(error === null ? stdout : undefined),
    );
  });

/** {@link ExecSync} on this machine, never through a shell. */
export const systemExecSync: ExecSync = (command, args) => {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  return result.status === 0 ? result.stdout : undefined;
};

/**
 * PowerShell's process list, with each start time as an ISO date. Its output is UTF-8 (#2568):
 * ConvertTo-Json writes a command line's curly quotes as they are, and the console's code page
 * then turns them into straight quotes, which break the JSON. Setting the output encoding sets the
 * code page of the console PowerShell is attached to, so {@link listProcesses} must run it with a
 * console of its own (as {@link systemExec} does), never with the caller's terminal inherited.
 */
export const WINDOWS_LIST =
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " +
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine," +
  "@{n='Started';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress";

export const POSIX_LIST = ["-A", "-ww", "-o", "pid=,ppid=,etime=,command="] as const;

/** Every process on the machine. */
export async function listProcesses(
  platform: NodeJS.Platform,
  exec: Exec,
  now: Date,
): Promise<Process[]> {
  if (platform === "win32") {
    const json = await exec("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      WINDOWS_LIST,
    ]);
    if (json === undefined) throw new Error("PowerShell couldn't list the processes.");
    return parseWindowsProcesses(json);
  }
  const text = await exec("ps", POSIX_LIST);
  if (text === undefined) throw new Error("ps couldn't list the processes.");
  return parsePs(text, now);
}

/**
 * Every running container's `visual:docker` run. No Docker, or Docker not running, is no
 * container, not an error.
 */
export async function listContainerRuns(exec: Exec, isCheckout: IsCheckout): Promise<HeavyRun[]> {
  const ids = ((await exec("docker", ["ps", "-q"])) ?? "").split(/\s+/).filter(Boolean);
  if (ids.length === 0) return [];
  const inspect = await exec("docker", ["inspect", ...ids]);
  return inspect === undefined ? [] : containerRuns(inspect, isCheckout);
}

/** A process's working directory: `/proc` on Linux, `lsof` on macOS; Windows doesn't show it. */
export function workingDirectory(
  platform: NodeJS.Platform,
  pid: number,
  exec: ExecSync,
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

/**
 * What to say of the processes whose records couldn't be read: each one's pid and program only,
 * never the rest of its command line, which can hold a site's text or a path.
 */
export function unreadableLine(processes: readonly Process[]): string {
  const named = processes.map(
    (each) => `pid ${each.pid} (${program(words(each.command)[0] ?? "") || "unknown"})`,
  );
  const records =
    processes.length === 1 ? "1 process record" : `${processes.length} process records`;
  return `${records} couldn't be read whole: ${named.join(", ")}. A heavy run named in one still counts.`;
}

/** What {@link scanMachine} reads the machine with; each defaults to the real one. */
export type ScanOptions = {
  readonly platform: NodeJS.Platform;
  /**
   * The process scanning, when it's left out with its ancestors: the claim of a `pnpm e2e` that
   * scans before it starts mustn't wait for that `pnpm e2e`.
   */
  readonly self?: number;
  readonly exec?: Exec;
  readonly execSync?: ExecSync;
  readonly readLink?: (path: string) => string;
  readonly isCheckout?: IsCheckout;
  readonly now?: Date;
  /** Told, once a scan, of the processes whose records couldn't be read ({@link unreadableLine}). */
  readonly warn?: (text: string) => void;
};

/**
 * The heavy runs going on the machine: the process list's and the containers', each once. Throws
 * when the process list can't be read.
 */
export async function scanMachine(options: ScanOptions): Promise<HeavyRun[]> {
  const {
    platform,
    self,
    exec = systemExec,
    execSync = systemExecSync,
    readLink = readlinkSync,
    isCheckout = isRepositoryCheckout,
    now = new Date(),
    warn,
  } = options;
  const [processes, fromContainers] = await Promise.all([
    listProcesses(platform, exec, now),
    listContainerRuns(exec, isCheckout),
  ]);
  const unreadable = processes.filter((each) => each.unreadable === true);
  if (unreadable.length > 0) warn?.(unreadableLine(unreadable));
  const found = runsWithPids(processes, {
    isCheckout,
    cwdOf: (pid) => workingDirectory(platform, pid, execSync, readLink),
  });
  const own = self === undefined ? new Set<number>() : ownProcesses(processes, self);
  const ours = found.filter((each) => own.has(each.pid)).map((each) => each.run);
  const others = found.filter((each) => !own.has(each.pid)).map((each) => each.run);
  // Merged with the caller's own runs first, so a container one of them started is theirs too,
  // then those are left out.
  return mergeRuns([...ours, ...others], fromContainers).slice(ours.length);
}
