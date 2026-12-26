import { type AskTimes, askPort, listenOn, portSchema } from "@webforge/tools/lib/heavy-run-port";
import { z } from "zod";

// The queue for the machine's heavy-run lock (#2906): the runs waiting for it, in the order they
// asked, across every worktree and session on the machine. `waitAndClaim` (`heavy-run-lock.ts`)
// joins it, and tries for the lock only while nobody is ahead; `machine-busy.ts` lists it. It says
// who tries, never who runs: the lock alone decides that.
//
// A waiting run's place is a listening port on 127.0.0.1, as the lock is: the first of a fixed list
// that it can listen on. Which one says nothing of its turn. Whoever connects gets the greeting
// line `webforge-heavy-run-waiting 1`, then one line of JSON, `{ run, worktree, pid, since, idleMs }`,
// the worktree by its folder name only. The system closes the port however the process ends (Ctrl+C,
// a crash, being killed outright, a restart), so a run that has gone has no place, and holds nobody
// up. Nothing is written to disk, and no process is ever looked up by its pid.
//
// Runs go by when they asked (`since`), then by pid, so any two agree which of them is first and
// they can't wait on each other in a ring. A run is waited for only while it's alive and moving:
// - refused: nobody listens, so the run has gone, and it stops counting at once;
// - accepted, but no answer in time: a run on a busy machine, which goes on counting for a minute
//   after its last answer, then doesn't. One that has never answered isn't known to be a run;
// - answered, but its wait hasn't gone round for 2 minutes (`idleMs`: a process scan that hangs,
//   say): it's passed over until it moves again.
//
// A run that can't have a port (all taken or reserved) is unseen by the others, but still waits for
// those that asked before it, and tries for a port again each time it asks.

/** A waiting run: what it is, its worktree's folder name, its process and when it asked. */
export type Waiter = {
  readonly run: string;
  readonly worktree: string;
  readonly pid: number;
  readonly since: Date;
};

/** What a place answers: its run, and how long ago that run's wait last went round. */
export type Place = Waiter & { readonly idleMs: number };

/**
 * The ports waiting runs listen on: 24, each 31 from the next, so a range Windows reserves (100
 * ports together, for Hyper-V or WSL) takes four of them at most.
 */
export const HEAVY_RUN_PLACES: readonly number[] = Array.from(
  { length: 24 },
  (_, index) => 28_801 + index * 31,
);

/** The first line a waiting run sends to whoever connects. */
export const PLACE_GREETING = "webforge-heavy-run-waiting 1";

/** How often a waiting run asks who is ahead of it. */
export const QUEUE_POLL_MS = 5_000;

/** How long a place that accepts connections but doesn't answer counts after its last answer. */
export const SILENT_PLACE_MS = 60_000;

/** How long a run's wait may go without going round before it's passed over. */
export const STUCK_PLACE_MS = 120_000;

/**
 * The queue's ports: `WEBFORGE_HEAVY_RUN_PLACES`, comma-separated, when it's set. Otherwise
 * {@link HEAVY_RUN_PLACES}, or none beside a lock on a port of its own (`WEBFORGE_HEAVY_RUN_PORT`,
 * as the tests set it), whose runs mustn't wait for the machine's real ones.
 */
export function heavyRunPlaces(env: NodeJS.ProcessEnv): readonly number[] {
  const given = env.WEBFORGE_HEAVY_RUN_PLACES;
  if (given === undefined || given === "") {
    return (env.WEBFORGE_HEAVY_RUN_PORT ?? "") === "" ? HEAVY_RUN_PLACES : [];
  }
  const parsed = z.array(portSchema).safeParse(given.split(","));
  if (!parsed.success) {
    throw new Error(
      `WEBFORGE_HEAVY_RUN_PLACES must be port numbers (1 to 65535), comma-separated, not ${given}.`,
    );
  }
  return parsed.data;
}

const placeLine = z.object({
  run: z.string().min(1).max(200),
  worktree: z
    .string()
    .max(260)
    .regex(/^[^\\/]*$/, "a folder name, not a path"),
  pid: z.number().int().nonnegative(),
  since: z.iso.datetime({ offset: true }),
  idleMs: z.number().nonnegative(),
});

/** The waiting run an answer names, or undefined when it's something else's. */
export function parsePlace(text: string): Place | undefined {
  const [greeting, line, ...rest] = text.split("\n");
  if (greeting !== PLACE_GREETING || line === undefined || rest.length === 0) return undefined;
  try {
    const parsed = placeLine.safeParse(JSON.parse(line));
    return parsed.success ? { ...parsed.data, since: new Date(parsed.data.since) } : undefined;
  } catch {
    return undefined;
  }
}

/** Sorts waiting runs into the order they go. */
function byTurn(one: Waiter, other: Waiter): number {
  return one.since.getTime() - other.since.getTime() || one.pid - other.pid;
}

/** Whether a run's wait has stopped going round, so nobody waits for it. */
export function isStuck(place: Place): boolean {
  return place.idleMs > STUCK_PLACE_MS;
}

/** What a place said: its run, "silent" (accepted, no answer in time), or "none" of the queue's. */
async function askPlace(port: number, times: AskTimes): Promise<Place | "silent" | "none"> {
  const asked = await askPort(port, times);
  if (asked.kind === "answered") return parsePlace(asked.text) ?? "none";
  return asked.kind === "unknown" ? "silent" : "none";
}

/** Every waiting run that answers now, stuck ones included, in the order they go. */
export async function waitingRuns(
  ports: readonly number[],
  times: AskTimes = {},
): Promise<Place[]> {
  const said = await Promise.all(ports.map((port) => askPlace(port, times)));
  return said.filter((each) => typeof each !== "string").toSorted(byTurn);
}

/** A run's place in the queue. */
export type Queue = {
  /**
   * The live runs that go before this one, in order. It asks the others each time, except that a
   * run found first asks again only after `pollMs`: nobody who asks later goes ahead
   * of it. Each call shows the others that this run's wait is moving.
   */
  readonly ahead: () => Promise<readonly Waiter[]>;
  /** Gives the place up. */
  readonly leave: () => Promise<void>;
};

/** How {@link joinQueue} asks; `now` is a clock in milliseconds that is never set back. */
export type QueueOptions = AskTimes & {
  readonly ports: readonly number[];
  /** How often a run found first asks again ({@link QUEUE_POLL_MS}). */
  readonly pollMs?: number;
  readonly now?: () => number;
};

/** Joins the queue as `me`; its port is taken when it first asks who is ahead. */
export function joinQueue(me: Waiter, options: QueueOptions): Queue {
  const { ports, pollMs = QUEUE_POLL_MS, now = () => performance.now() } = options;
  let mine: { readonly port: number; readonly release: () => Promise<void> } | undefined;
  let movedAt = now();
  let firstAt: number | undefined;
  /** What each port's run last answered, and when. */
  const seen = new Map<number, { readonly place: Place; readonly at: number }>();

  const answer = () =>
    `${PLACE_GREETING}\n${JSON.stringify({ ...me, since: me.since.toISOString(), idleMs: Math.round(now() - movedAt) })}\n`;

  const takePlace = async () => {
    for (const port of ports) {
      const listening = await listenOn(port, answer);
      if (typeof listening !== "string") {
        mine = { port, release: listening.release };
        // Whoever had it before has gone.
        seen.delete(port);
        return;
      }
    }
  };

  return {
    ahead: async () => {
      movedAt = now();
      if (firstAt !== undefined && now() - firstAt < pollMs) return [];
      if (mine === undefined) await takePlace();
      await Promise.all(
        ports
          .filter((port) => port !== mine?.port)
          .map(async (port) => {
            const said = await askPlace(port, options);
            if (typeof said !== "string") seen.set(port, { place: said, at: now() });
            else if (said === "none" || now() - (seen.get(port)?.at ?? now()) > SILENT_PLACE_MS) {
              seen.delete(port);
            }
          }),
      );
      const ahead = [...seen.values()]
        .map(({ place }) => place)
        .filter((place) => !isStuck(place) && byTurn(place, me) < 0)
        .toSorted(byTurn);
      firstAt = ahead.length === 0 ? now() : undefined;
      return ahead;
    },
    leave: async () => {
      await mine?.release();
      mine = undefined;
    },
  };
}
