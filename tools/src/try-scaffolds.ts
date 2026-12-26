// Tries every scaffold (#2366): writes each kind `pnpm scaffold` and `pnpm new-component` make
// into a tree of its own, then runs the quick check over what they wrote and changed: the static
// checks (types, Biome, package boundaries, unused code, strings, help pages) and every test those
// files reach. `scaffold.test.ts` checks the text a scaffold writes; this checks that it compiles
// and passes its own tests and the repository's, as `docs/extending.md` promises. Nothing it
// writes is kept.
//
// Usage (the root "try-scaffolds" script, a heavy run that claims the machine itself):
//   node tools/src/try-scaffolds.ts
//
// It claims the machine only for the tests (#2722). The tree, its install, the scaffolds and the
// static checks of what they wrote (`pnpm check:static` in the tree) go first, unclaimed, so a
// scaffold that writes a type error fails at once and never waits its turn. Holding the machine,
// it then runs the quick check there without them (`--static-checked`), or with them if the tree
// changed meanwhile (`runClaimed` in tools/src/lib/heavy-run-lock.ts). The process scan counts it
// as a claimer, never a run, until then (tools/src/lib/heavy-run-scan.ts).
//
// On GitHub's runners (`GITHUB_ACTIONS`), it writes into the job's own checkout, which is thrown
// away, and refuses one with changes. Anywhere else it writes into a worktree of HEAD in the
// system's temporary folder, installs it and removes it, whatever the outcome, Ctrl+C included:
// what isn't committed isn't tried, and it says so. A tree a run killed outright left is removed
// when the next one starts. CI runs it on every pull request that touches a scaffold or a file one
// edits (ci.yml's `scaffolds`), and nightly on `main`.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type ClaimedRun,
  isChildRunning,
  pnpmCommand,
  type RunContext,
  runClaimed,
  staticChecksFirst,
  thisWorktree,
  worktreeState,
} from "@webforge/tools/lib/heavy-run-lock";

/** A scaffold to try: the tool in tools/src, and its arguments. */
export type Trial = { readonly tool: "scaffold" | "new-component"; readonly args: string[] };

/**
 * Every kind, with names no file has, which don't collide: their edits to the shared lists (the
 * areas, the strings, the IPC domains, the app's features, the catalogue) have to compose, as a
 * second scaffold's do on the first's. The panel and commands go in the area before them.
 */
export const TRIALS: readonly Trial[] = [
  { tool: "scaffold", args: ["area", "Trialarea"] },
  { tool: "scaffold", args: ["area", "Trialwindow", "--window"] },
  { tool: "scaffold", args: ["panel", "Trialpanel", "--area", "trialarea"] },
  { tool: "scaffold", args: ["commands", "TrialCommand", "--area", "trialarea"] },
  { tool: "scaffold", args: ["field-kind", "Trialfield"] },
  { tool: "scaffold", args: ["ipc-domain", "Trialapp", "--app", "A trial: never registered"] },
  { tool: "scaffold", args: ["ipc-domain", "Trialsite", "--site"] },
  {
    tool: "new-component",
    args: [
      "Trialsection",
      "--place",
      "section",
      "--help-page",
      "sections",
      // Drawn by no component and nowhere in the editor, as `pnpm icons-check` asks.
      "--icon",
      "flask-conical",
      "--category",
      "features",
    ],
  },
];

/** The name each scratch tree's folder starts with, in the temporary folder. */
const TREE_PREFIX = "webforge-scaffolds-";

/** What trying the scaffolds needs from its machine. */
export type TrySteps = {
  /** The tree to write in, and how to be rid of it after (nothing to do on CI). */
  readonly tree: () => { readonly root: string; readonly remove: () => void };
  /** Runs `command` with `args` in `cwd`, its output straight through: its exit code. */
  readonly run: (command: string, args: readonly string[], cwd: string) => number;
  /** The files changed or added in `root` since HEAD. */
  readonly changed: (root: string) => string[];
  /** The quick check of `files` in `root`, holding the machine for its tests: its exit code. */
  readonly check: (root: string, files: readonly string[]) => Promise<number>;
  readonly log: (line: string) => void;
};

/** Writes every scaffold in its own tree and checks the result: true when it all passed. */
export async function tryScaffolds(
  steps: TrySteps,
  trials: readonly Trial[] = TRIALS,
): Promise<boolean> {
  const { root, remove } = steps.tree();
  try {
    for (const { tool, args } of trials) {
      steps.log(`[scaffolds] pnpm ${tool} ${args.join(" ")}`);
      if (steps.run("node", [`tools/src/${tool}.ts`, ...args], root) !== 0) {
        steps.log(`[scaffolds] Failed: pnpm ${tool} ${args[0] ?? ""} wrote nothing usable.`);
        return false;
      }
    }
    const files = steps.changed(root);
    steps.log(`[scaffolds] Checking the ${files.length} file(s) they wrote or changed.`);
    const passed = (await steps.check(root, files)) === 0;
    steps.log(`[scaffolds] ${passed ? "Passed" : "Failed: what a scaffold wrote fails a check"}.`);
    return passed;
  } finally {
    remove();
  }
}

/**
 * The quick check of `files` in the tree at `root`, as `runClaimed` runs it (#2722): the static
 * checks first, unclaimed, then the tests holding the machine, without the static checks while the
 * tree is as they found it. Not the tools' own tests: they test the scaffolds against the
 * repository as it is, which the scaffolds have just changed; CI's unit tests run them on the real
 * tree.
 */
export function checkRun(root: string, files: readonly string[], context: RunContext): ClaimedRun {
  const pnpm = pnpmCommand(context.env, context.nodePath, context.platform);
  const check = ["tools/src/check-quick.ts", "--except", "tools/", ...files];
  return {
    run: "try-scaffolds",
    worktree: thisWorktree(),
    cwd: root,
    command: context.nodePath,
    args: check,
    first: staticChecksFirst(pnpm, () => worktreeState(root), [...check, "--static-checked"]),
    env: context.env,
    platform: context.platform,
    log: context.log,
  };
}

/** The paths in `git status --porcelain -z --no-renames` output: each file changed or added. */
export function changedIn(status: string): string[] {
  return status
    .split("\0")
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3));
}

/**
 * Whether to write in this checkout rather than a scratch tree: only on GitHub's runners, whose
 * checkout is thrown away. Never because `CI` happens to be set in someone's shell, which would
 * write some 60 files among their own work.
 */
export function inPlace(env: NodeJS.ProcessEnv): boolean {
  return env.GITHUB_ACTIONS === "true";
}

/**
 * The scratch trees in `git worktree list --porcelain` output that runs killed outright left:
 * those under `temp` in a folder named as this tool names them.
 */
export function leftTrees(list: string, temp: string): string[] {
  return list
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim())
    .filter((path) => isScratchTree(path, temp));
}

/**
 * Whether `path` is a scratch tree this tool made in `temp`: `<temp>/webforge-scaffolds-<x>/tree`
 * exactly, never anything else there, as removing one removes its parent folder too.
 */
export function isScratchTree(path: string, temp: string): boolean {
  const forward = (each: string) => each.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
  const base = `${forward(temp)}/${TREE_PREFIX}`;
  const at = forward(path);
  return at.startsWith(base) && /^[^/]+\/tree$/.test(at.slice(base.length));
}

/** How `run` starts `command`: Node itself without a shell; anything else through Windows' one. */
export function spawnOf(
  command: string,
  platform: NodeJS.Platform,
  node: string,
): { readonly file: string; readonly shell: boolean } {
  return command === "node"
    ? { file: node, shell: false }
    : { file: command, shell: platform === "win32" };
}

/**
 * `command` run with `args` in `cwd`, its output straight through. Node itself is run without a
 * shell, which would split an argument with spaces (`--app "…"`) on Windows; pnpm through the
 * shell that finds its shim there.
 */
function run(command: string, args: readonly string[], cwd: string): number {
  const { file, shell } = spawnOf(command, process.platform, process.execPath);
  return spawnSync(file, args, { cwd, stdio: "inherit", shell }).status ?? 1;
}

/** `git` run in `cwd`: its output, or an error naming what failed. */
function git(args: readonly string[], cwd: string): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

/**
 * Removes the scratch tree at `root` and its temporary parent, never throwing, so a run's result
 * is what it says. What can't be removed (a held file, a path too long) is named, to delete by
 * hand.
 */
function removeTree(root: string, log: (line: string) => void): void {
  // Only a tree this tool made, whose parent is its own folder: never the temporary folder.
  if (!isScratchTree(root, tmpdir())) {
    log(`[scaffolds] Not removing ${root}: it isn't a scratch tree of this tool's.`);
    return;
  }
  // One whose folder has gone already only needs git to forget it.
  if (existsSync(root)) {
    try {
      git(["-c", "core.longpaths=true", "worktree", "remove", "--force", root], ".");
    } catch (error) {
      log(`[scaffolds] Couldn't remove the scratch tree: delete ${dirname(root)} by hand.`);
      log(error instanceof Error ? error.message : String(error));
    }
  }
  try {
    rmSync(dirname(root), { recursive: true, force: true });
    git(["worktree", "prune"], ".");
  } catch {
    // Named above when the tree itself stayed; an empty parent left is harmless.
  }
}

/** A worktree of HEAD in the temporary folder, installed: for a run off GitHub's runners. */
function worktree(log: (line: string) => void): { root: string; remove: () => void } {
  for (const left of leftTrees(git(["worktree", "list", "--porcelain"], "."), tmpdir())) {
    log(`[scaffolds] Removing ${left}, which a run stopped outright left.`);
    removeTree(left, log);
  }
  if (git(["status", "--porcelain"], ".").trim() !== "") {
    log("[scaffolds] Only what's committed is tried: this checkout has changes that aren't.");
  }
  const root = join(mkdtempSync(join(tmpdir(), TREE_PREFIX)), "tree");
  git(["worktree", "add", "--detach", root, "HEAD"], ".");
  const remove = () => removeTree(root, log);
  if (run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], root) !== 0) {
    remove();
    throw new Error("Couldn't install the worktree's dependencies");
  }
  return { root, remove };
}

/** This checkout, on GitHub's runners: refused if it has changes, which the scaffolds would mix. */
function thisCheckout(): { root: string; remove: () => void } {
  if (git(["status", "--porcelain"], ".").trim() !== "") {
    throw new Error("try-scaffolds writes into this checkout only when it has no changes");
  }
  return { root: ".", remove: () => {} };
}

/** What {@link onInterrupt} listens on: this process, in the tool. */
type Interruptible = { on(event: "SIGINT", listener: () => void): unknown };

/**
 * What Ctrl+C does. It reaches this process and the one it's running alike: that one ends, its run
 * returns non-zero and `finally` removes the tree, so while a child runs (`childRunning`: the
 * heavy-run lock's {@link isChildRunning}) it does nothing here; without a handler, Node would end here
 * first. With no child, waiting its turn for the machine (#2722), it removes the tree and ends.
 * Only Ctrl+C: a stop sent to this process alone (SIGTERM, SIGHUP) still ends it, and the tree it
 * leaves goes when the next run starts.
 */
export function onInterrupt(
  target: Interruptible,
  stop: {
    readonly childRunning: () => boolean;
    readonly remove: () => void;
    readonly log: (line: string) => void;
    readonly exit: (code: number) => void;
  },
): void {
  target.on("SIGINT", () => {
    if (stop.childRunning()) return;
    stop.log("[scaffolds] Stopped (Ctrl+C).");
    stop.remove();
    stop.exit(130);
  });
}

if (import.meta.main) {
  const log = (line: string) => console.log(line);
  let scratch: { root: string; remove: () => void } | undefined;
  onInterrupt(process, {
    childRunning: isChildRunning,
    remove: () => scratch?.remove(),
    log,
    exit: (code) => process.exit(code),
  });
  const context = { env: process.env, platform: process.platform, nodePath: process.execPath, log };
  const passed = await tryScaffolds({
    tree: () => {
      scratch = inPlace(process.env) ? thisCheckout() : worktree(log);
      return scratch;
    },
    run,
    changed: (root) =>
      changedIn(git(["status", "--porcelain", "-z", "-uall", "--no-renames"], root)),
    check: (root, files) => runClaimed(checkRun(root, files, context)),
    log,
  });
  if (!passed) process.exitCode = 1;
}
