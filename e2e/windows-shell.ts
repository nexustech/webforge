import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";

// A PowerShell script made ready before a test needs it, then told to act with one line (#2433,
// #2432). Starting PowerShell and compiling a script's calls takes seconds on Windows, longer than
// autosave's 2 s after an edit, so a test that sends the app a window message straight after an
// edit makes the script ready first. The script prints `ready` once it has done the slow part,
// then reads one line and acts only if it starts with `word`, never when its input closes (a
// worker that ends early). Used by `cdp-app.ts`' close and `autosave.spec.ts`' session end.

/** What a made-ready script did once told, as {@link PreparedShell.act} gives it. */
type ShellResult = {
  /** The script's exit code: 0 when it acted, its own codes otherwise. */
  readonly code: number | null;
  /** The last line it printed, its answer. */
  readonly last: string;
  /** All it printed, and wrote as errors, for a failure's message. */
  readonly output: string;
};

/** A script made ready, as {@link preparedPowerShell} gives it. */
export type PreparedShell = {
  /** Sends `word`, and `args` after it, on one line; resolves once the script has exited. */
  act(args?: string): Promise<ShellResult>;
  /** Ends the script if it was never told: in a `finally`. */
  dispose(): void;
};

/**
 * Starts PowerShell with `script` and waits, `readyWithinMs` at most, for it to print `ready` on a
 * line of its own. A script that exits first, or fails to start, throws with its exit code and
 * what it printed. Windows only.
 */
export async function preparedPowerShell(
  script: string,
  { word, readyWithinMs = 20_000 }: { readonly word: string; readonly readyWithinMs?: number },
): Promise<PreparedShell> {
  const shell = spawn(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      // No progress records: PowerShell writes them to its error stream as CLIXML.
      Buffer.from(`$ProgressPreference = 'SilentlyContinue'` + "\n" + script, "utf16le").toString(
        "base64",
      ),
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  /** What the script printed: its `ready` and its answer. */
  let output = "";
  /** What it wrote as errors, kept apart so they're never taken for its answer. */
  let errors = "";
  let failure: Error | undefined;
  shell.stdout.setEncoding("utf8");
  shell.stderr.setEncoding("utf8");
  shell.stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  shell.stderr.on("data", (chunk: string) => {
    errors += chunk;
  });
  shell.on("error", (error) => {
    failure = error;
  });
  // A script that has exited no longer reads its input: writing to it fails, and is said below.
  shell.stdin.on("error", (error) => {
    failure ??= error;
  });
  const exited = once(shell, "exit").then(
    ([code]) => code as number | null,
    () => null,
  );
  const running = () => shell.exitCode === null && shell.signalCode === null;
  const printed = () =>
    [output.trim(), errors.trim() && `errors: ${errors.trim()}`].filter(Boolean).join("; ") ||
    "nothing";
  const said = () =>
    `PowerShell ${failure === undefined ? `exited ${String(shell.exitCode)}` : `failed: ${failure.message}`}; it printed: ${printed()}`;
  try {
    await expect
      .poll(() => /^ready\r?$/m.test(output) || !running() || failure !== undefined, {
        message: `PowerShell, ready to ${word}`,
        timeout: shortLimit(readyWithinMs, "it has to end inside its caller's own limit"),
      })
      .toBe(true);
  } catch (error) {
    shell.kill();
    throw error;
  }
  if (!/^ready\r?$/m.test(output)) {
    shell.kill();
    throw new Error(`PowerShell wasn't ready to ${word}: ${said()}`);
  }
  return {
    async act(args) {
      if (!running()) throw new Error(`PowerShell can't ${word}: ${said()}`);
      shell.stdin.end(`${word}${args === undefined ? "" : ` ${args}`}\n`);
      const code = await exited;
      if (failure !== undefined) throw new Error(`PowerShell couldn't ${word}: ${said()}`);
      return { code, last: output.trim().split(/\r?\n/).at(-1) ?? "", output: printed() };
    },
    dispose() {
      if (running()) shell.kill();
    },
  };
}
