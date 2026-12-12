// Tries every scaffold (#2366): writes each kind `pnpm scaffold` and `pnpm new-component` make
// into a tree of its own, then runs the quick check over what they wrote and changed: the static
// checks (types, Biome, package boundaries, unused code, strings, help pages) and every test those
// files reach. `scaffold.test.ts` checks the text a scaffold writes; this checks that it compiles
// and passes its own tests and the repository's, as `docs/extending.md` promises. Nothing it
// writes is kept.
//
// Usage (the root "try-scaffolds" script, a heavy run: tools/src/heavy-run.ts):
//   node tools/src/try-scaffolds.ts
//
// On CI (`CI` set) it writes into the job's own checkout, which is thrown away. Here, it writes
// into a worktree of HEAD in the system's temporary folder, installs it, and removes it, whatever
// the outcome: what isn't committed isn't tried, and it says so. CI runs it on every pull request
// that touches a scaffold or a file one edits (ci.yml's `scaffolds`), and nightly on `main`.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
      "--category",
      "features",
    ],
  },
];

/** What trying the scaffolds needs from its machine. */
export type TrySteps = {
  /** The tree to write in, and how to be rid of it after (nothing to do on CI). */
  readonly tree: () => { readonly root: string; readonly remove: () => void };
  /** Runs `command` with `args` in `cwd`, its output straight through: its exit code. */
  readonly run: (command: string, args: readonly string[], cwd: string) => number;
  /** The files changed or added in `root` since HEAD. */
  readonly changed: (root: string) => string[];
  readonly log: (line: string) => void;
};

/** Writes every scaffold in its own tree and checks the result: true when it all passed. */
export function tryScaffolds(steps: TrySteps, trials: readonly Trial[] = TRIALS): boolean {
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
    // Not the tools' own tests: they test the scaffolds against the repository as it is, which
    // the scaffolds have just changed; CI's unit tests run them on the real tree.
    const check = ["tools/src/check-quick.ts", "--except", "tools/", ...files];
    const passed = steps.run("node", check, root) === 0;
    steps.log(`[scaffolds] ${passed ? "Passed" : "Failed: what a scaffold wrote fails a check"}.`);
    return passed;
  } finally {
    remove();
  }
}

/** The paths in `git status --porcelain -z` output: each file changed or added. */
export function changedIn(status: string): string[] {
  return status
    .split("\0")
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3));
}

/** `command` run with `args` in `cwd`, through the shell that finds pnpm's shims on Windows. */
function run(command: string, args: readonly string[], cwd: string): number {
  return (
    spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" })
      .status ?? 1
  );
}

/** `git` run in `cwd`: its output, or an error naming what failed. */
function git(args: readonly string[], cwd: string): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

/** A worktree of HEAD in the temporary folder, installed: for a run that isn't on CI. */
function worktree(log: (line: string) => void): { root: string; remove: () => void } {
  if (git(["status", "--porcelain"], ".").trim() !== "") {
    log("[scaffolds] Only what's committed is tried: this checkout has changes that aren't.");
  }
  const root = join(mkdtempSync(join(tmpdir(), "webforge-scaffolds-")), "tree");
  git(["worktree", "add", "--detach", root, "HEAD"], ".");
  const remove = () => {
    git(["worktree", "remove", "--force", root], ".");
  };
  // Electron unpacks its binary the first time it's required, so on a fresh install two test
  // workers did it at once and one failed ("Cannot create a file when that file already exists"):
  // it's unpacked once, before any test runs, as a checkout people work in already has it. That's
  // #2390: this step comes out once it's fixed.
  const ready =
    run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], root) === 0 &&
    run("pnpm", ["--filter", "@webforge/desktop", "run", "ensure-electron"], root) === 0;
  if (!ready) {
    remove();
    throw new Error("Couldn't install the worktree's dependencies");
  }
  return { root, remove };
}

if (import.meta.main) {
  const log = (line: string) => console.log(line);
  const passed = tryScaffolds({
    tree: () => (process.env.CI ? { root: ".", remove: () => {} } : worktree(log)),
    run,
    changed: (root) => changedIn(git(["status", "--porcelain", "-z", "-uall"], root)),
    log,
  });
  if (!passed) process.exitCode = 1;
}
