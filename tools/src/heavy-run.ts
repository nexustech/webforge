// What each heavy script in the root package.json runs (#2131): it claims the machine, waiting
// its turn while another heavy run holds it, then runs the script's own command, `<script>:run`,
// and lets go when that ends (CLAUDE.md, _One heavy run at a time on a shared machine_).
//
// Usage (the root "check", "check:quick", "e2e", "e2e:packaged", "e2e:perf", "visual",
// "visual:docker", "template-thumbnails", "try-scaffolds" and "bench" scripts):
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

import { pnpmCommand, runClaimed, thisWorktree } from "@webforge/tools/lib/heavy-run-lock";
import { messageOf } from "@webforge/tools/lib/run";

/** What a heavy run needs from its process. */
export type HeavyRunContext = {
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly nodePath: string;
  readonly log: (line: string) => void;
};

/** Runs `<script>:run` with `args`, holding the machine; its exit code (2 for a bad call). */
export async function heavyRun(argv: readonly string[], context: HeavyRunContext): Promise<number> {
  const [script, ...args] = argv;
  if (script === undefined || script === "" || script.startsWith("-")) {
    context.log("Usage: node tools/src/heavy-run.ts <script> [args…]");
    return 2;
  }
  const pnpm = pnpmCommand(context.env, context.nodePath, context.platform);
  return runClaimed({
    run: script,
    worktree: thisWorktree(),
    command: pnpm.command,
    args: [...pnpm.prefix, "run", `${script}:run`, ...args],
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
