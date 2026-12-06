import { execFile } from "node:child_process";

/** One running process: its id, its parent's and its name. */
export type Listed = { readonly id: number; readonly parent: number; readonly name: string };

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
      { timeout: COMMAND_LIMIT_MS, killSignal: "SIGKILL", windowsHide: true },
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
        'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.Name)" }',
      ])
    : await output("ps", ["-A", "-o", "pid=,ppid=,comm="]);
  return text
    .split(/\r?\n/)
    .map((line) => (windows ? line.split(",") : line.trim().split(/\s+/)))
    .filter((parts) => parts.length >= 3)
    .map(([id, parent, ...name]) => ({
      id: Number(id),
      parent: Number(parent),
      name: name.join(windows ? "," : " "),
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
