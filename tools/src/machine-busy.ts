// Which heavy runs are going on this machine, and in which worktree (#1759; CLAUDE.md, _One heavy
// run at a time on a shared machine_).
//
// Usage (the root "machine-busy" script):
//   pnpm machine-busy      lists each heavy run and its worktree; exits 1 while one runs (or one of
//                          the lock's ports doesn't answer in time, as a holder on a busy machine
//                          may not), 0 when none, and 2 when it can't list the processes or all
//                          five of the lock's ports are unusable (one that is gets a warning line)
//   pnpm machine-busy --claim -- <command…>
//                          claims the machine as a heavy script does (waiting its turn), runs the
//                          command, and exits with its code: for a heavy command that isn't a script
//
// The heavy scripts claim the machine themselves (`tools/src/heavy-run.ts`, #2131): the lock's
// ports name its holder, which this asks first. The machine is busy while the lock is held or the
// process scan shows a heavy run (`tools/src/lib/heavy-run-scan.ts`), so a run started outside the
// scripts (`npx playwright test`), or a container that outlived its run, still counts; a claim
// waits for those too. Only a worktree's folder name is printed, and nothing of a command line.
//
// This file has no relative imports so Node can run it directly with type stripping: it shares
// code through `@webforge/tools/lib/…` (tools/README.md).

import { basename, resolve } from "node:path";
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
import { claimedRunName, type HeavyRun, scanMachine } from "@webforge/tools/lib/heavy-run-scan";
import { messageOf } from "@webforge/tools/lib/run";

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
  unanswered: readonly number[] = [],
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
  const silent = unanswered.map(
    (port) =>
      `  port ${port} of the heavy-run lock's didn't answer in time, as a heavy run's may not ` +
      "on a busy machine",
  );
  if (lines.length === 0 && silent.length === 0) {
    return { text: "No heavy run is going on this machine.", exitCode: 0 };
  }
  const count = lines.length === 1 ? "1 heavy run is" : `${lines.length} heavy runs are`;
  return {
    text: [
      lines.length === 0
        ? "A heavy run may be going on this machine:"
        : `${count} going on this machine:`,
      ...lines,
      ...silent,
      "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
    ].join("\n"),
    exitCode: 1,
  };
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

/**
 * What the lock's ports say, as the report needs it: the holder, or none; the ports that didn't
 * answer in time, when none is held; and a warning for each port that's something else's. Throws
 * {@link StrangerOnPortError} when every one is.
 */
export function holderIn(found: PortsHolding): {
  readonly holder: Holder | undefined;
  readonly unanswered: readonly number[];
  readonly warnings: readonly string[];
} {
  if (found.kind === "stranger") throw new StrangerOnPortError(found.strangers);
  return {
    holder: found.kind === "held" ? found.holder : undefined,
    unanswered: found.kind === "unknown" ? found.unanswered.map(({ port }) => port) : [],
    warnings: found.strangers.map(
      ({ port, why }) =>
        `Warning: port ${port}, one of the heavy-run lock's, is taken by something else (${why}); ` +
        "the lock uses another.",
    ),
  };
}

if (import.meta.main) {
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
    const found = holderIn(await holderOfAny(heavyRunPorts(process.env)));
    for (const warning of found.warnings) console.error(warning);
    const runs = await scanMachine({ platform: process.platform });
    const here = resolve(import.meta.dirname, "../..").replaceAll("\\", "/");
    const { text, exitCode } = report(runs, here, found.holder, found.unanswered);
    console.log(text);
    process.exit(exitCode);
  } catch (error) {
    console.error(messageOf(error));
    process.exit(2);
  }
}
