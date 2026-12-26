import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import {
  claim,
  clock,
  type Lock,
  runClaimed,
  type Waiting,
  waitAndClaim,
  waitingLine,
} from "./heavy-run-lock.js";
import { claimingEnv, freePort, freePorts, serverFactory } from "./heavy-run-lock.test-helper.js";
import {
  HEAVY_RUN_PLACES,
  heavyRunPlaces,
  joinQueue,
  PLACE_GREETING,
  type Place,
  parsePlace,
  type Queue,
  SILENT_PLACE_MS,
  STUCK_PLACE_MS,
  type Waiter,
  waitingRuns,
} from "./heavy-run-places.js";

// The queue for the heavy-run lock (#2906), all on ports of the tests' own. Each waits for what it
// checks to happen, with no time of its own to beat (#2626): only the test's timeout ends it.
const LONG = { timeout: scaledTestTimeout(60_000) };
/** Waits as long as the test may. */
const POLL = { timeout: LONG.timeout, interval: 20 };

const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 9, minute));
const waiter = (run: string, minute: number, pid = minute): Waiter => ({
  run,
  worktree: `${run}-tree`,
  pid,
  since: at(minute),
});
const said = (place: Place) =>
  `${PLACE_GREETING}\n${JSON.stringify({ ...place, since: place.since.toISOString() })}\n`;

describe("joinQueue", () => {
  const server = serverFactory();
  const queues: Queue[] = [];
  afterEach(async () => {
    for (const queue of queues.splice(0)) await queue.leave();
  });
  /** A queue whose clock the test moves, and which asks each time. */
  function join_(me: Waiter, ports: readonly number[], clockAt = { ms: 0 }) {
    const queue = joinQueue(me, { ports, pollMs: 0, answerMs: 200, now: () => clockAt.ms });
    queues.push(queue);
    return queue;
  }

  it("puts runs in the order they asked, whichever port each has, then by pid", async () => {
    const ports = await freePorts(4);
    const third = join_(waiter("bench", 3), ports);
    expect(await third.ahead()).toEqual([]);
    const second = join_(waiter("e2e", 2, 8), ports);
    expect(await second.ahead()).toEqual([]);
    const first = join_(waiter("visual", 2, 7), ports);
    expect(await first.ahead()).toEqual([]);
    expect(await second.ahead()).toMatchObject([waiter("visual", 2, 7)]);
    expect(await third.ahead()).toMatchObject([waiter("visual", 2, 7), waiter("e2e", 2, 8)]);
    expect((await waitingRuns(ports)).map((each) => each.run)).toEqual(["visual", "e2e", "bench"]);
    await first.leave();
    expect(await second.ahead()).toEqual([]);
    expect(await third.ahead()).toMatchObject([waiter("e2e", 2, 8)]);
  });

  it("keeps the time it asked when it gets a port only later, and waits its turn without one", async () => {
    const [port = 0] = await freePorts(1);
    const early = join_(waiter("check", 1), [port]);
    await early.ahead();
    const middle = join_(waiter("e2e", 2), [port]);
    // The only port is taken: nobody sees it, but it sees who asked before it.
    expect(await middle.ahead()).toMatchObject([waiter("check", 1)]);
    await early.leave();
    expect(await middle.ahead()).toEqual([]);
    expect(await waitingRuns([port])).toMatchObject([waiter("e2e", 2)]);
  });

  it("asks nobody again, once first, until its poll has passed", async () => {
    const [port = 0, other = 0] = await freePorts(2);
    const clockAt = { ms: 0 };
    const queue = joinQueue(waiter("e2e", 5), {
      ports: [port, other],
      pollMs: 1_000,
      now: () => clockAt.ms,
    });
    queues.push(queue);
    expect(await queue.ahead()).toEqual([]);
    await server(other, said({ ...waiter("check", 1), idleMs: 0 }));
    clockAt.ms = 999;
    expect(await queue.ahead()).toEqual([]);
    clockAt.ms = 1_000;
    expect(await queue.ahead()).toMatchObject([waiter("check", 1)]);
  });

  it("stops counting a run at once when its port is refused", async () => {
    const [port = 0, other = 0] = await freePorts(2);
    const gone = await server(other, said({ ...waiter("check", 1), idleMs: 0 }));
    const queue = join_(waiter("e2e", 5), [port, other]);
    expect(await queue.ahead()).toHaveLength(1);
    await new Promise((done) => gone.close(done));
    // The clock hasn't moved: no grace.
    expect(await queue.ahead()).toEqual([]);
  });

  it("counts a run that falls silent for a minute after its last answer, then not", async () => {
    const [port = 0, other = 0] = await freePorts(2);
    const clockAt = { ms: 0 };
    const answering = await server(other, said({ ...waiter("check", 1), idleMs: 0 }));
    const queue = join_(waiter("e2e", 5), [port, other], clockAt);
    expect(await queue.ahead()).toHaveLength(1);
    await new Promise((done) => answering.close(done));
    await server(other, undefined);
    clockAt.ms = SILENT_PLACE_MS;
    expect(await queue.ahead()).toHaveLength(1);
    clockAt.ms = SILENT_PLACE_MS + 1;
    expect(await queue.ahead()).toEqual([]);
  });

  it("never counts a port that has only been silent, or that's something else's", async () => {
    const [port = 0, silent = 0, web = 0] = await freePorts(3);
    await server(silent, undefined);
    await server(web, "HTTP/1.1 400 Bad Request\r\n\r\n", "asked");
    expect(await join_(waiter("e2e", 5), [silent, web, port]).ahead()).toEqual([]);
    // It took the one port it could.
    expect(await waitingRuns([port])).toHaveLength(1);
  });

  it("passes over a run whose wait has stopped going round, until it moves again", async () => {
    const ports = await freePorts(2);
    const clockAt = { ms: 0 };
    const stuck = join_(waiter("check", 1), ports, clockAt);
    await stuck.ahead();
    const queue = join_(waiter("e2e", 5), ports);
    clockAt.ms = STUCK_PLACE_MS;
    expect(await queue.ahead()).toHaveLength(1);
    clockAt.ms = STUCK_PLACE_MS + 1;
    expect(await queue.ahead()).toEqual([]);
    // Listed all the same, with how long it's been.
    expect(await waitingRuns(ports)).toMatchObject([{ idleMs: STUCK_PLACE_MS + 1 }, {}]);
    await stuck.ahead();
    expect(await queue.ahead()).toHaveLength(1);
  });
});

describe("a place's answer and settings", () => {
  it("reads a waiting run's answer, and nothing else", () => {
    const place = { ...waiter("e2e", 5), idleMs: 12 };
    expect(parsePlace(said(place))).toEqual(place);
    expect(parsePlace(said(place).trimEnd())).toBeUndefined();
    expect(parsePlace(said({ ...place, worktree: "D:/dev/x" }))).toBeUndefined();
    expect(parsePlace(`${PLACE_GREETING}\nnot json\n`)).toBeUndefined();
    expect(parsePlace(said(place).replace(PLACE_GREETING, "webforge-heavy-run 1"))).toBeUndefined();
  });

  it("takes the machine's places, the ones given, or none beside a lock on a port of its own", () => {
    expect(heavyRunPlaces({})).toBe(HEAVY_RUN_PLACES);
    expect(HEAVY_RUN_PLACES).toHaveLength(24);
    expect(heavyRunPlaces({ WEBFORGE_HEAVY_RUN_PORT: "4000" })).toEqual([]);
    expect(
      heavyRunPlaces({ WEBFORGE_HEAVY_RUN_PORT: "4000", WEBFORGE_HEAVY_RUN_PLACES: "4001,4002" }),
    ).toEqual([4001, 4002]);
    expect(() => heavyRunPlaces({ WEBFORGE_HEAVY_RUN_PLACES: "4001,x" })).toThrow(
      /WEBFORGE_HEAVY_RUN_PLACES must be port numbers/,
    );
    expect(heavyRunPlaces(claimingEnv(4000))).toEqual([]);
  });

  it("says who is ahead, and who holds the machine unless it's one of them", () => {
    const holder = { run: "e2e", worktree: "stream-a", pid: 1, started: at(2) };
    const ahead = [waiter("check", 3), waiter("visual", 4)];
    const names = `check in check-tree (${clock(at(3))}) and visual in visual-tree (${clock(at(4))}).`;
    expect(waitingLine({ kind: "behind", ahead, holder })).toBe(
      `Waiting for e2e in stream-a, since ${clock(at(2))}. 2 runs asked before this one: ${names}`,
    );
    expect(waitingLine({ kind: "behind", ahead: ahead.slice(0, 1), holder: undefined })).toBe(
      `Waiting its turn. 1 run asked before this one: check in check-tree (${clock(at(3))}).`,
    );
  });
});

const LIB = pathToFileURL(join(import.meta.dirname, "heavy-run-lock.ts")).href;

/** A process that waits its turn, prints "waiting" at its first wait and "claimed", and holds on. */
const WAITER = `
const { waitAndClaim } = await import(process.env.LIB);
let told = false;
await waitAndClaim(
  { run: process.env.RUN, worktree: "tree", pid: process.pid },
  {
    ports: JSON.parse(process.env.PORTS),
    places: JSON.parse(process.env.PLACES),
    pollMs: 20,
    queuePollMs: 40,
    onWait: () => { if (!told) console.log("waiting"); told = true; },
  },
);
console.log("claimed");
setInterval(() => {}, 60_000);
`;

describe("waitAndClaim, in the order runs asked", () => {
  const server = serverFactory();
  const children: ChildProcess[] = [];
  const locks: Lock[] = [];
  afterEach(async () => {
    for (const child of children.splice(0)) child.kill("SIGKILL");
    for (const lock of locks.splice(0)) await lock.release();
  });

  async function held(port: number): Promise<Lock> {
    const result = await claim({ run: "holder", worktree: "tree", pid: process.pid }, [port]);
    if (result.kind !== "claimed") throw new Error(result.kind);
    locks.push(result.lock);
    return result.lock;
  }

  /** Starts a waiting process, and gives it once it waits, in the queue. */
  async function waiting(run: string, port: number, places: readonly number[], order: string[]) {
    const child = spawn(process.execPath, ["--input-type=module", "-e", WAITER], {
      env: {
        ...process.env,
        LIB,
        RUN: run,
        PORTS: JSON.stringify([port]),
        PLACES: JSON.stringify(places),
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    children.push(child);
    let text = "";
    child.stdout.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      if (text.includes("claimed") && !order.includes(run)) order.push(run);
    });
    await expect.poll(() => text, POLL).toContain("waiting");
    return child;
  }

  const killed = (child: ChildProcess) =>
    new Promise<void>((done) => {
      child.on("close", () => done());
      child.kill("SIGKILL");
    });

  it("gives the machine to each in turn, and skips one killed while it waited", LONG, async () => {
    const [port = 0, ...places] = await freePorts(7);
    const holder = await held(port);
    const order: string[] = [];
    const runs = [];
    for (const run of ["one", "two", "three", "four", "five"]) {
      runs.push(await waiting(run, port, places, order));
    }
    const [one, two, three, four] = runs;
    if (!one || !two || !three || !four) throw new Error("not started");
    await killed(two);
    expect((await waitingRuns(places)).map((each) => each.run)).toEqual([
      "one",
      "three",
      "four",
      "five",
    ]);
    await holder.release();
    await expect.poll(() => order, POLL).toEqual(["one"]);
    // Killed while it holds the machine, too: the next goes.
    await killed(one);
    await expect.poll(() => order, POLL).toEqual(["one", "three"]);
    await killed(three);
    await expect.poll(() => order, POLL).toEqual(["one", "three", "four"]);
    await killed(four);
    await expect.poll(() => order, POLL).toEqual(["one", "three", "four", "five"]);
    // The last holds the lock, and no place any more.
    await expect.poll(() => waitingRuns(places), POLL).toEqual([]);
  });

  it(
    "never runs beside a worktree from before the queue, and keeps its own order",
    LONG,
    async () => {
      const [port = 0, ...places] = await freePorts(5);
      const holder = await held(port);
      let running = 0;
      let most = 0;
      const order: string[] = [];
      const go = async (run: string, lock: Lock) => {
        most = Math.max(most, ++running);
        order.push(run);
        await new Promise((done) => setTimeout(done, 30));
        running--;
        await lock.release();
      };
      // As `waitAndClaim` was: it tries whenever it likes, and knows of no queue.
      const old = async (run: string) => {
        for (;;) {
          const result = await claim({ run, worktree: "old", pid: process.pid }, [port]);
          if (result.kind === "claimed") return go(run, result.lock);
          await new Promise((done) => setTimeout(done, 25));
        }
      };
      const inTurn = (run: string, pid: number) => {
        let told = false;
        const done = waitAndClaim(
          { run, worktree: "new", pid },
          {
            ports: [port],
            places,
            // A later one asks more often, so only the queue keeps it behind.
            pollMs: 120 / pid ** 2,
            queuePollMs: 20,
            onWait: () => {
              told = true;
            },
          },
        ).then((lock) => go(run, lock));
        return { done, told: () => told };
      };
      const all: Promise<void>[] = [old("old-1"), old("old-2"), old("old-3")];
      for (const [index, run] of ["new-1", "new-2", "new-3"].entries()) {
        const each = inTurn(run, index + 1);
        all.push(each.done);
        await expect.poll(each.told, POLL).toBe(true);
      }
      await holder.release();
      await Promise.all(all);
      expect(most).toBe(1);
      expect(order).toHaveLength(6);
      expect(order.filter((run) => run.startsWith("new"))).toEqual(["new-1", "new-2", "new-3"]);
    },
  );

  it(
    "names the holder and those ahead, but not one ahead that's trying the lock",
    LONG,
    async () => {
      const [port = 0, place = 0, other = 0] = await freePorts(3);
      const first = joinQueue(
        { ...waiter("check", 1, 77), since: new Date(Date.now() - 60_000) },
        { ports: [place] },
      );
      onTestFinished(() => first.leave());
      await first.ahead();
      const holder = await held(port);
      const told: Waiting[] = [];
      const options = { ports: [port], places: [place, other], queuePollMs: 20, pollMs: 10 };
      const mine = waitAndClaim(
        { run: "e2e", worktree: "tree", pid: 5 },
        { ...options, remindMs: 0, onWait: (each) => told.push(each) },
      );
      await expect
        .poll(() => told.at(-1), POLL)
        .toMatchObject({ kind: "behind", ahead: [{ run: "check" }], holder: { run: "holder" } });
      await holder.release();
      const trying = await claim({ run: "check", worktree: "tree", pid: 77 }, [port]);
      if (trying.kind !== "claimed") throw new Error(trying.kind);
      await expect
        .poll(() => told.at(-1), POLL)
        .toMatchObject({ kind: "behind", holder: undefined });
      const before = told.length;
      // Free, but it isn't its turn: it goes on waiting until the one ahead leaves.
      await trying.lock.release();
      await expect.poll(() => told.length, POLL).toBeGreaterThan(before + 5);
      expect(told.at(-1)).toMatchObject({ kind: "behind" });
      await first.leave();
      locks.push(await mine);
    },
  );

  it(
    "claims without a place when every port of the queue's is something else's",
    LONG,
    async () => {
      const [port = 0, taken = 0] = await freePorts(2);
      await server(taken, "HTTP/1.1 400 Bad Request\r\n\r\n");
      const lock = await waitAndClaim(
        { run: "e2e", worktree: "tree", pid: 5 },
        { ports: [port], places: [taken], onWait: () => {} },
      );
      locks.push(lock);
      expect(lock.port).toBe(port);
    },
  );

  it("takes no place while its static checks run, nor when they fail", LONG, async () => {
    const port = await freePort();
    const places = await freePorts(1);
    const log: string[] = [];
    const running = runClaimed({
      run: "check",
      worktree: "tree",
      command: process.execPath,
      args: ["-e", ""],
      first: {
        command: process.execPath,
        args: ["-e", "setTimeout(() => process.exit(1), 300)"],
        state: async () => "same",
        passedArgs: ["-e", ""],
      },
      env: claimingEnv(port, { WEBFORGE_HEAVY_RUN_PLACES: places.join(",") }),
      platform: process.platform,
      log: (line) => log.push(line),
    });
    const seen: Place[] = [];
    let over = false;
    void running.finally(() => {
      over = true;
    });
    while (!over) seen.push(...(await waitingRuns(places)));
    expect(await running).toBe(1);
    expect(seen).toEqual([]);
    expect(log.at(-1)).toBe("The static checks failed, so check never claimed the machine.");
  });
});
