import { execFile } from "node:child_process";

/**
 * One running process: its id, its parent's, its name, and when it started, as the system writes
 * it (empty where it doesn't say), which tells it from a later process given the same id.
 */
export type Listed = {
  readonly id: number;
  readonly parent: number;
  readonly name: string;
  readonly started: string;
};

/** How long listing or ending processes may take. */
const COMMAND_LIMIT_MS = 30_000;

/**
 * Runs `file` with `args`: what it printed ("" if it failed or ran too long), and its own id.
 */
function output(file: string, args: readonly string[]): Promise<{ text: string; id?: number }> {
  return new Promise((resolve) => {
    const run = execFile(
      file,
      args,
      {
        timeout: COMMAND_LIMIT_MS,
        killSignal: "SIGKILL",
        windowsHide: true,
        // The C locale's dates and names, which `ps`' `lstart` is read as.
        env: { ...process.env, LC_ALL: "C" },
      },
      (_error, stdout) => resolve({ text: String(stdout), ...(run.pid ? { id: run.pid } : {}) }),
    );
  });
}

/**
 * The machine's processes (#2043): from Windows' process list, or `ps` elsewhere. Empty if they
 * can't be listed in time. The listing's own process, gone by then, isn't among them.
 */
export async function listProcesses(): Promise<readonly Listed[]> {
  const windows = process.platform === "win32";
  const { text, id: listing } = windows
    ? await output("powershell.exe", [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId),$($_.ParentProcessId),$(if ($_.CreationDate) { $_.CreationDate.ToString('o') }),$($_.Name)\" }",
      ])
    : // `lstart` is five words: "Thu Dec 11 05:00:00 2026".
      await output("ps", ["-A", "-o", "pid=,ppid=,lstart=,comm="]);
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (windows) {
        const [id = "", parent = "", started = "", ...name] = line.split(",");
        return { id, parent, started, name: name.join(",") };
      }
      const [id = "", parent = "", ...rest] = line.trim().split(/\s+/);
      return { id, parent, started: rest.slice(0, 5).join(" "), name: rest.slice(5).join(" ") };
    })
    .filter((each) => each.name !== "")
    .map(({ id, parent, started, name }) => ({
      id: Number(id),
      parent: Number(parent),
      started,
      name,
    }))
    .filter((each) => Number.isInteger(each.id) && each.id > 0 && each.id !== listing);
}

/** The processes under `root`, each with how deep it is (0 for its children). */
export function descendants(
  listed: readonly Listed[],
  root: number,
): readonly (Listed & { readonly depth: number })[] {
  const found: (Listed & { readonly depth: number })[] = [];
  const walk = (parent: number, depth: number) => {
    for (const child of listed.filter((each) => each.parent === parent && each.id !== parent)) {
      found.push({ ...child, depth });
      // Windows reuses ids, so a loop is possible: no tree here is this deep.
      if (depth < 8) walk(child.id, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

/**
 * Ends process `id` and everything under it, by its id, never by name: on this machine the same
 * browser can be the person's own, or another run's. Windows ends the tree itself; elsewhere each
 * process under it is ended, the deepest first.
 */
export async function killTree(id: number, listed?: readonly Listed[]): Promise<void> {
  if (process.platform === "win32") {
    await output("taskkill", ["/PID", String(id), "/T", "/F"]);
    return;
  }
  const under = descendants(listed ?? (await listProcesses()), id);
  for (const each of [...under].sort((a, b) => b.depth - a.depth)) signal(each.id);
  signal(id);
}

/** Sends SIGKILL to `id`, if it's still there. */
function signal(id: number): void {
  try {
    process.kill(id, "SIGKILL");
  } catch {
    // Already gone.
  }
}

/**
 * The names of the browsers' processes the export's specs launch (#2329), as the last part of what
 * the system lists: macOS' `ps` gives the whole path (…/Playwright.app/Contents/MacOS/Playwright).
 */
const BROWSER_PROCESS =
  /(?:^|[/])(?:playwright(?:\.exe)?|pw_run|minibrowser|webkit|chrome|chromium|headless_shell|msedge|firefox)[^/]*$/i;

/**
 * The browser's processes under `worker` (#2329): each child of the worker named as a browser is
 * (Playwright launches it), with every process under it. Never the worker's other children, such as
 * a test's server. Playwright gives no launched browser's process id, so it's found by its name.
 */
export function browserProcesses(listed: readonly Listed[], worker: number): readonly Listed[] {
  return descendants(listed, worker)
    .filter((each) => each.depth === 0 && BROWSER_PROCESS.test(each.name))
    .flatMap((root) => [root, ...descendants(listed, root.id)]);
}

/** Resolves `true` once `promise` has settled, or `false` after `ms`. */
const settlesWithin = (promise: Promise<unknown>, ms: number): Promise<boolean> =>
  Promise.race([
    promise.then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms).unref()),
  ]);

/** What {@link closeWithin} lists, ends and reports processes with: the real ones by default. */
export type CloseWithinTools = {
  readonly list: () => Promise<readonly Listed[]>;
  readonly kill: (id: number, listed: readonly Listed[]) => Promise<void>;
  readonly report: (line: string) => void;
};

/**
 * Waits up to `limitMs` for `closing`, the browser's close (#2043, #2329). If it hasn't settled by
 * then, lists the processes again and ends the browser's:
 * - each of `recorded` (its processes as they were before it closed) still running as the same
 *   process, its id, name and start time all as recorded, since Windows gives a gone process's id
 *   to another within seconds; with
 * - the browser's processes under `worker` now, in case the listing before the close failed.
 *
 * It ends only the tops of what it found, each with everything under it, so no id is ended after
 * its process has gone and its id may have been taken. Likely, the browser's own processes outlive
 * its first one and hold its pipes, so its close never ends on its own (#2329). Says on one line
 * what it ended and what it skipped, then waits up to `afterMs` more. Playwright's own close of the
 * browser comes after, with no limit: if ending these didn't end it, the stall watch (#2043) does.
 */
export async function closeWithin(
  closing: Promise<unknown>,
  recorded: readonly Listed[],
  options: {
    readonly name: string;
    readonly limitMs: number;
    readonly afterMs: number;
    readonly worker?: number;
    readonly tools?: CloseWithinTools;
  },
): Promise<"closed" | "ended"> {
  const tools = options.tools ?? {
    list: listProcesses,
    kill: killTree,
    report: (line: string) => console.error(line),
  };
  if (await settlesWithin(closing, options.limitMs)) return "closed";
  const now = await tools.list();
  const same = (was: Listed) =>
    now.some(
      (each) => each.id === was.id && each.name === was.name && each.started === was.started,
    );
  const found = new Map<number, Listed>();
  for (const each of recorded.filter(same)) found.set(each.id, each);
  for (const each of browserProcesses(now, options.worker ?? process.pid)) found.set(each.id, each);
  // The tops: those whose parent isn't among them. Ending one ends everything under it.
  const tops = [...found.values()].filter((each) => !found.has(each.parent));
  for (const each of tops) await tools.kill(each.id, now);
  const named = (list: readonly Listed[]) =>
    list.map((each) => `${each.name} (${each.id})`).join(", ") || "none";
  const skipped = recorded.filter((each) => !found.has(each.id));
  tools.report(
    `${options.name}'s browser didn't close within ${options.limitMs / 1000} s (#2329): ended ` +
      named(tops) +
      (found.size > tops.length ? `, with the ${found.size - tops.length} under them` : "") +
      (skipped.length === 0 ? "" : `; gone, or their ids taken since: ${named(skipped)}`) +
      ".",
  );
  await settlesWithin(closing, options.afterMs);
  return "ended";
}
