// Which heavy runs are going on this machine, and in which worktree (#1759; CLAUDE.md, _One heavy
// run at a time on a shared machine_).
//
// Usage (the root "machine-busy" script):
//   pnpm machine-busy      lists each heavy run and its worktree, then the runs waiting for the
//                          machine, in the order they'll go, each with its process ID (to stop one
//                          its session left behind); exits 1 while one runs or is about to (a live
//                          run waits and none is going), 0 when none is, and 2 when it can't list
//                          the processes or all five of the lock's ports are unusable (one that is
//                          gets a warning line)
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
// A port of the lock's that accepts connections but doesn't answer in time is busy only while the
// scan finds a heavy run: a holder slow to answer on a busy machine has its run showing. With none,
// it's taken for something else's (a Docker or WSL port proxy with nothing behind it, say), with
// a warning, so a loop that waits for exit 0 never waits on it forever. A claim waits on such a
// port for a minute before it skips it (`heavy-run-lock.ts`), and a heavy script started meanwhile
// claims the machine itself. `WEBFORGE_HEAVY_RUN_SCAN=0` turns the process scan off, for the tests.
//
// The waiting runs are the queue's (`tools/src/lib/heavy-run-places.ts`, #2906). One whose wait has
// stopped moving is listed, and doesn't make the machine busy: the others pass it over. A run from a
// worktree without the queue waits unlisted.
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
  SILENT,
  StrangerOnPortError,
  thisWorktree,
} from "@webforge/tools/lib/heavy-run-lock";
import {
  heavyRunPlaces,
  isStuck,
  type Place,
  waitingRuns,
} from "@webforge/tools/lib/heavy-run-places";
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

/** A listed run: its name, its worktree's folder, and what else is known of it. */
function line(run: string, where: string, notes: readonly string[]): string {
  return `${run} in ${where}${notes.length === 0 ? "" : ` (${notes.join(", ")})`}`;
}

/** "1 heavy run is", "2 heavy runs are". */
function counted(count: number): string {
  return count === 1 ? "1 heavy run is" : `${count} heavy runs are`;
}

/** The waiting runs' lines, in the order they'll go, or none. */
function waitingLines(waiting: readonly Place[]): readonly string[] {
  if (waiting.length === 0) return [];
  return [
    `${counted(waiting.length)} waiting, in the order asked:`,
    ...waiting.map((each, index) => {
      const idle = Math.floor(each.idleMs / 60_000);
      const stuck = isStuck(each) ? [`stuck for ${idle} minutes, so passed over`] : [];
      const notes = [`since ${clock(each.since)}`, `process ${each.pid}`, ...stuck];
      return `  ${index + 1}. ${line(each.run, each.worktree, notes)}`;
    }),
  ];
}

/**
 * What to print, and the exit code: 1 while a heavy run is going (the lock's holder, or one the
 * scan found) or about to (none is, and one waiting is moving), 0 when none is.
 * The holder's run, if the scan found it too, is listed once, and a port that didn't answer in time
 * after the runs. The runs in the queue follow, but for the holder, which keeps its place there
 * until it starts.
 */
export function report(
  runs: readonly HeavyRun[],
  here: string,
  holder?: Holder,
  unanswered: readonly number[] = [],
  queued: readonly Place[] = [],
): { readonly text: string; readonly exitCode: 0 | 1 } {
  const scanned = [...runs];
  const waiting = queued.filter((each) => each.pid !== holder?.pid);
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
    const starting = waiting.some((each) => !isStuck(each));
    const none = starting
      ? "No heavy run is going on this machine, but one that's waiting is about to start."
      : "No heavy run is going on this machine.";
    return { text: [none, ...waitingLines(waiting)].join("\n"), exitCode: starting ? 1 : 0 };
  }
  return {
    text: [
      `${counted(lines.length)} going on this machine:`,
      ...lines.map((each) => `  ${each}`),
      ...unanswered.map(
        (port) =>
          `  port ${port} of the heavy-run lock's didn't answer in time, as a heavy run's may ` +
          "not on a busy machine",
      ),
      "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch> (-f only=quick: Check and the unit tests alone), or some E2E files there: pnpm e2e:github <files>",
      ...waitingLines(waiting),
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
 * answer in time, when none is held and the scan finds a run (`running`); and a warning for each
 * port that's something else's, one that doesn't answer while no run is going included. Throws
 * {@link StrangerOnPortError} when every one is.
 */
export function holderIn(
  found: PortsHolding,
  running: boolean,
): {
  readonly holder: Holder | undefined;
  readonly unanswered: readonly number[];
  readonly warnings: readonly string[];
} {
  if (found.kind === "stranger") throw new StrangerOnPortError(found.strangers);
  const silent =
    found.kind === "unknown" && !running
      ? found.unanswered.map(({ port }) => ({ port, why: `${SILENT}, and no heavy run is going` }))
      : [];
  const strangers = [...found.strangers, ...silent].toSorted((one, other) => one.port - other.port);
  if (found.kind === "unknown" && !running && !found.anyFree) {
    throw new StrangerOnPortError(strangers);
  }
  return {
    holder: found.kind === "held" ? found.holder : undefined,
    unanswered: found.kind === "unknown" && running ? found.unanswered.map(({ port }) => port) : [],
    warnings: strangers.map(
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
    const [ports, queued] = await Promise.all([
      holderOfAny(heavyRunPorts(process.env)),
      waitingRuns(heavyRunPlaces(process.env)),
    ]);
    if (ports.kind === "stranger") throw new StrangerOnPortError(ports.strangers);
    const runs =
      process.env.WEBFORGE_HEAVY_RUN_SCAN === "0"
        ? []
        : await scanMachine({
            platform: process.platform,
            waiting: async () => queued,
          });
    const found = holderIn(ports, runs.length > 0);
    for (const warning of found.warnings) console.error(warning);
    const here = resolve(import.meta.dirname, "../..").replaceAll("\\", "/");
    const { text, exitCode } = report(runs, here, found.holder, found.unanswered, queued);
    console.log(text);
    process.exit(exitCode);
  } catch (error) {
    console.error(messageOf(error));
    process.exit(2);
  }
}
