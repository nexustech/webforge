// What each heavy script in the root package.json runs (#2131): it claims the machine, waiting
// its turn while another heavy run holds it (runs go in the order they asked, #2906), then runs the
// script's own command, `<script>:run`, and lets go when that ends (CLAUDE.md, _One heavy run at a
// time on a shared machine_).
//
// Usage (the root "check", "check:quick", "e2e", "e2e:packaged", "e2e:perf", "visual",
// "visual:docker", "template-thumbnails" and "bench" scripts; "try-scaffolds" claims for itself):
//   node tools/src/heavy-run.ts <script> [args…]
//
// It runs `pnpm run <script>:run [args…]`, each argument as it was given (`pnpm e2e
// app/x.spec.ts` reaches Playwright, `pnpm visual:docker --update` visual-docker.ts), with its
// output and exit code straight through. It waits while another run holds the machine, and while
// the process scan finds a heavy run going without the lock (one not started through the scripts,
// or left going by a claim that was killed), leaving out its own; it says whom it waits for, at
// once and every 3 minutes, and never gives up. On CI (`CI` set), and inside a run that holds the
// machine already (`WEBFORGE_HEAVY_RUN`, which it sets for its child), it runs the script without
// claiming. It exits 2 only when all five of the lock's ports are unusable, saying what to do
// (`tools/src/lib/heavy-run-lock.ts`).
//
// `check` and `check:quick` take the static checks (`pnpm check:static`) first, unclaimed, and
// claim only once they pass, so a typo fails at once and never waits its turn (#2722). Holding
// the machine, they then run without them: `check:tests`, and `check:quick:run
// --static-checked`. If the worktree changed while they waited, they run in full, the static
// checks included. On CI and inside a held run the steps are the same, with no claim.

import { checkedArgs } from "@webforge/tools/lib/check-quick-args";
import {
  pnpmCommand,
  type RunContext,
  runClaimed,
  staticChecksFirst,
  thisWorktree,
  worktreeState,
} from "@webforge/tools/lib/heavy-run-lock";
import { messageOf } from "@webforge/tools/lib/run";

/** What a heavy run needs from its process. */
export type HeavyRunContext = RunContext & {
  /** What the static checks checked: {@link worktreeState} of this folder when it's left out. */
  readonly state?: () => Promise<string>;
};

/**
 * The scripts that take the static checks first, before they claim (#2722), and what each runs,
 * holding the machine, once they've passed: the script and its first arguments, which leave them
 * out.
 */
const STATIC_FIRST: Readonly<Record<string, readonly string[]>> = {
  check: ["check:tests"],
  "check:quick": ["check:quick:run", "--static-checked"],
};

/** Runs `<script>:run` with `args`, holding the machine; its exit code (2 for a bad call). */
export async function heavyRun(argv: readonly string[], context: HeavyRunContext): Promise<number> {
  const [script, ...args] = argv;
  if (script === undefined || script === "" || script.startsWith("-")) {
    context.log("Usage: node tools/src/heavy-run.ts <script> [args…]");
    return 2;
  }
  if (script === "check:quick") {
    // An argument check-quick refuses is refused now, before the static checks and the wait.
    try {
      checkedArgs(process.cwd(), args);
    } catch (error) {
      context.log(messageOf(error));
      return 2;
    }
  }
  const pnpm = pnpmCommand(context.env, context.nodePath, context.platform);
  const passed = STATIC_FIRST[script];
  const state = context.state ?? (() => worktreeState(process.cwd()));
  const first =
    passed && staticChecksFirst(pnpm, state, [...pnpm.prefix, "run", ...passed, ...args]);
  return runClaimed({
    run: script,
    worktree: thisWorktree(),
    command: pnpm.command,
    args: [...pnpm.prefix, "run", `${script}:run`, ...args],
    first,
    env: context.env,
    platform: context.platform,
    log: context.log,
  });
}

if (import.meta.main) {
  try {
    process.exitCode = await heavyRun(process.argv.slice(2), {
      env: process.env,
      platform: process.platform,
      nodePath: process.execPath,
      log: (line) => console.error(line),
    });
  } catch (error) {
    console.error(messageOf(error));
    process.exitCode = 2;
  }
}
